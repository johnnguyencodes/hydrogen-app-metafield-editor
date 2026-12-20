// The pull engine: Shopify admin -> .sync/state.json. Never sends a mutation
// and never writes content files.
import type { Canonical, GidLookup } from "../mappers/shared";
import { stateLookup } from "../mappers/shared";
import { diffLines, selectKey, short } from "./diff";
import { loadContent } from "./pushContent";
import { readRemote, type Request } from "./pushShopify";
import { canonicalHash, loadState, saveState } from "./state";

export type PullOptions = {
  accept?: string;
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
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

export async function runPull(
  options: PullOptions,
  request: Request,
  log: (line: string) => void = console.log,
): Promise<void> {
  const statePath = options.statePath ?? ".sync/state.json";
  const state = await loadState(statePath);
  const keys = Object.keys(state.entities).sort();
  if (keys.length === 0) {
    log("Nothing in sync state: nothing to pull.");
    return;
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

  if (options.accept === undefined) {
    if (changed.length === 0 && deleted.length === 0) {
      log("No changes in Shopify since the last sync.");
      return;
    }

    const content = loadContent(options.contentRoot);
    const locals = new Map(
      content.entities.map((e) => [`${e.type}:${e.handle}`, e]),
    );
    const fromState = stateLookup(state);
    const lookup: GidLookup = (key) =>
      key.startsWith("photo-file:")
        ? fromState(key)
        : (remote.get(key)?.gid ?? fromState(key));

    if (changed.length > 0) {
      log(
        'Changed in Shopify ("your file" is the content file now, not the last synced value):',
      );
      for (const key of changed) {
        log(`\n  ${key}`);
        const local = locals.get(key);
        if (!local) {
          log("      (no content file) Shopify now:");
          const canonical = remote.get(key)!.canonical;
          for (const name of Object.keys(canonical.fields).sort()) {
            log(`      ${name}: ${short(canonical.fields[name])}`);
          }
          continue;
        }
        let wanted: Canonical;
        try {
          wanted = local.canonical(lookup);
        } catch (err) {
          log(`      cannot compare: ${(err as Error).message}`);
          continue;
        }
        const lines = diffLines(wanted, remote.get(key)!.canonical, [
          "your file",
          "Shopify now",
        ]);
        for (const line of lines) log(line);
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
        "\nEdit your files to match, then run: npm run pull -- --accept <handle|type:handle|all>",
      );
    }
    log("\nPreview: nothing was changed.");
    return;
  }

  let targets: string[];
  if (options.accept === "all") {
    targets = changed;
    for (const key of deleted) log(`skipped ${key}: deleted in Shopify`);
    if (targets.length === 0) {
      log("Nothing to accept.");
      return;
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
      return;
    }
    targets = [key];
  }

  for (const key of targets) {
    state.entities[key] = {
      ...state.entities[key],
      remoteHash: canonicalHash(remote.get(key)!.canonical),
    };
  }
  await saveState(state, statePath);
  for (const key of targets) log(`accepted ${key}`);
}
