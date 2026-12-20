// The pull engine: Shopify admin -> .sync/state.json. Never sends a mutation
// and never writes content files.
import type { Canonical, GidLookup } from "../mappers/shared";
import { stateLookup } from "../mappers/shared";
import { comparable, diffLines, selectKey, short } from "./diff";
import { loadContent, type LocalEntity } from "./pushContent";
import { readRemote, type Request } from "./pushShopify";
import {
  canonicalHash,
  loadState,
  REMOTE_ONLY,
  saveState,
  type EntityState,
} from "./state";

export type PullOptions = {
  accept?: string;
  /** With accept: keep the file, so the next push overwrites Shopify. */
  keepLocal?: boolean;
  contentRoot?: string;
  statePath?: string;
};

export function parsePullArgs(args: string[]): PullOptions {
  const options: PullOptions = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--accept") {
      const value = args[++i];
      if (!value || value.startsWith("--")) {
        throw new Error("--accept needs a handle, type:handle or all");
      }
      options.accept = value;
    } else if (arg === "--keep-local") {
      options.keepLocal = true;
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  if (options.keepLocal && options.accept === undefined) {
    throw new Error("--keep-local only works with --accept");
  }
  return options;
}

export async function runPull(
  options: PullOptions,
  request: Request,
  log: (line: string) => void = console.log,
): Promise<{ refused: number }> {
  const statePath = options.statePath ?? ".sync/state.json";
  const state = await loadState(statePath);
  // No GID: push uploaded the photo's file but has not created it yet.
  const keys = Object.keys(state.entities)
    .filter((key) => state.entities[key].gid)
    .sort();
  if (keys.length === 0) {
    log("Nothing in sync state: nothing to pull.");
    return { refused: 0 };
  }

  const remote = await readRemote(
    request,
    keys
      .filter((key) => key.startsWith("product:"))
      .map((key) => key.slice("product:".length)),
  );

  const deleted = keys.filter((key) => !remote.has(key));
  const changed = keys.filter(
    (key) =>
      remote.has(key) &&
      canonicalHash(remote.get(key)!.canonical) !==
        state.entities[key].remoteHash,
  );

  // Loaded on first use: most runs have nothing to compare.
  let locals: Map<string, LocalEntity> | undefined;
  const localFor = (key: string) => {
    locals ??= new Map(
      loadContent(options.contentRoot).entities.map((e) => [
        `${e.type}:${e.handle}`,
        e,
      ]),
    );
    return locals.get(key);
  };
  const fromState = stateLookup(state);
  const lookup: GidLookup = (key) =>
    key.startsWith("photo-file:")
      ? fromState(key)
      : (remote.get(key)?.gid ?? fromState(key));

  /** How the content file differs from Shopify now; no lines means it matches. */
  const compare = (key: string, local: LocalEntity) => {
    const found = remote.get(key)!.canonical;
    let wanted: Canonical;
    try {
      wanted = local.canonical(lookup);
    } catch (err) {
      return { lines: [`      cannot compare: ${(err as Error).message}`] };
    }
    const matches =
      canonicalHash(wanted) === canonicalHash(comparable(wanted, found));
    return {
      lines: matches
        ? []
        : diffLines(wanted, found, ["your file", "Shopify now"]),
      localHash: matches ? canonicalHash(wanted) : undefined,
    };
  };

  const shopifyFields = (key: string) =>
    Object.entries(remote.get(key)!.canonical.fields)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, value]) => `      ${name}: ${short(value)}`);

  if (options.accept === undefined) {
    if (changed.length === 0 && deleted.length === 0) {
      log("No changes in Shopify since the last sync.");
      return { refused: 0 };
    }

    if (changed.length > 0) {
      log(
        'Changed in Shopify ("your file" is the content file now, not the last synced value):',
      );
      for (const key of changed) {
        log(`\n  ${key}`);
        const local = localFor(key);
        if (!local) {
          log("      (no content file) Shopify now:");
          shopifyFields(key).forEach((line) => log(line));
          continue;
        }
        const { lines } = compare(key, local);
        lines.forEach((line) => log(line));
        if (lines.length === 0)
          log("      (your file already matches Shopify)");
      }
    }

    if (deleted.length > 0) {
      log("\nDeleted in Shopify (or the handle changed):");
      for (const key of deleted) log(`  ${key}`);
    }

    if (changed.length > 0) {
      log(
        "\nEdit your files to match, then run: npm run pull -- --accept <handle|type:handle|all>" +
          "\nOr add --keep-local to keep your file and overwrite Shopify on the next push.",
      );
    }
    log("\nPreview: nothing was changed.");
    return { refused: 0 };
  }

  let targets: string[];
  if (options.accept === "all") {
    targets = changed;
    for (const key of deleted) log(`skipped ${key}: deleted in Shopify`);
    if (targets.length === 0) {
      log("Nothing to accept.");
      return { refused: 0 };
    }
  } else {
    const key = selectKey(keys, options.accept, "--accept");
    if (deleted.includes(key)) {
      throw new Error(
        `--accept: ${key} is deleted in Shopify, there is nothing to accept`,
      );
    }
    if (!changed.includes(key)) {
      log(`Nothing to accept: ${key} has not changed in Shopify.`);
      return { refused: 0 };
    }
    targets = [key];
  }

  const accepted: string[] = [];
  let refused = 0;
  const refuse = (key: string, reason: string, lines: string[]) => {
    refused++;
    log(`refused ${key}: ${reason}`);
    lines.forEach((line) => log(line));
  };
  for (const key of targets) {
    const entry = state.entities[key];
    const update: Partial<EntityState> = {
      remoteHash: canonicalHash(remote.get(key)!.canonical),
    };
    const local = localFor(key);
    if (local) {
      const { lines, localHash } = compare(key, local);
      if (localHash !== undefined) update.localHash = localHash;
      // "" never matches, so the next push writes the file's version.
      else if (options.keepLocal) update.localHash = "";
      else {
        refuse(
          key,
          `your file differs from Shopify. Edit the file to match, or use --accept ${key} --keep-local ` +
            "to keep your file and overwrite Shopify on the next push.",
          lines,
        );
        continue;
      }
    } else if (entry.localHash !== REMOTE_ONLY && !options.keepLocal) {
      // Accepting would let `push --delete` remove the admin's change.
      refuse(
        key,
        `its content file was removed. Restore the file, or use --accept ${key} --keep-local ` +
          "to keep it removed (push --apply --delete then deletes it). Shopify now:",
        shopifyFields(key),
      );
      continue;
    }
    state.entities[key] = { ...entry, ...update };
    accepted.push(key);
  }
  if (accepted.length > 0) await saveState(state, statePath);
  for (const key of accepted) log(`accepted ${key}`);
  if (options.accept === "all") {
    log(`\n${accepted.length} accepted, ${refused} refused`);
  }
  return { refused };
}
