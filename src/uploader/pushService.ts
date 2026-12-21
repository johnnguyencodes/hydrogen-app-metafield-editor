// The Gallery tab's push button: git safety checks, Preview, Apply, commit and
// git push. Never passes --force, --adopt or --delete to the push engine, and
// never applies unless a clean preview of the same content came first.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { buildCommitMessage, previewVerdict } from "./pushVerdict";
import { classifyStatus } from "./gitStatus";
import type { PlanEntry, PushResult } from "../sync/push";

export type GitResult = { code: number; stdout: string; stderr: string };
export type Git = (args: string[]) => Promise<GitResult>;

export type PushDeps = {
  git: Git;
  /** Runs the push engine; `apply` is the only option the UI ever sets. */
  runPush: (apply: boolean, log: (line: string) => void) => Promise<PushResult>;
  /** Identifies the content that a preview was made from. */
  fingerprint: () => string;
  /** Path prefixes that a push may commit, relative to the repo root. */
  allowed: string[];
};

export type ServiceReply = { status: number; body: Record<string, unknown> };

const PULL_HELP = "Run `git pull --autostash` in the terminal, then reload this page.";

export function createPushService(deps: PushDeps) {
  const { git, allowed } = deps;
  let running = false;
  let lastPreview:
    | { fingerprint: string; canApply: boolean; plan: PlanEntry[] }
    | undefined;

  const busy = (): ServiceReply => ({
    status: 409,
    body: { errors: ["A push is already running."] },
  });

  /** Returns what stops a push (stop) and what only warns (outside). */
  async function checks(): Promise<{ stop?: string; outside: string[] }> {
    const branch = await git(["rev-parse", "--abbrev-ref", "HEAD"]);
    const name = branch.stdout.trim();
    if (branch.code !== 0 || name !== "main") {
      return { stop: `This checkout is on "${name || "?"}", not main. Switch to main first.`, outside: [] };
    }
    const fetched = await git(["fetch", "origin"]);
    if (fetched.code !== 0) {
      return { stop: `git fetch failed: ${fetched.stderr.trim() || "unknown error"}`, outside: [] };
    }
    const behind = await git(["rev-list", "--count", "HEAD..origin/main"]);
    if (behind.code !== 0) {
      return { stop: `Could not compare with origin/main: ${behind.stderr.trim()}`, outside: [] };
    }
    if (Number(behind.stdout.trim()) > 0) {
      return {
        stop: `This checkout is ${behind.stdout.trim()} commit(s) behind origin/main. ${PULL_HELP}`,
        outside: [],
      };
    }
    const status = await git(["status", "--porcelain"]);
    if (status.code !== 0) {
      return { stop: `git status failed: ${status.stderr.trim()}`, outside: [] };
    }
    return { outside: classifyStatus(status.stdout, allowed).outside };
  }

  const outsideWarning = (outside: string[]) =>
    `Uncommitted changes outside content/ and .sync/ (commit or stash them first): ${outside.join(", ")}`;

  async function preview(): Promise<ServiceReply> {
    if (running) return busy();
    running = true;
    try {
      lastPreview = undefined;
      const check = await checks();
      if (check.stop) return { status: 200, body: { stage: "preview", stopped: check.stop } };
      const fingerprint = deps.fingerprint();
      const log: string[] = [];
      const { errors, plan } = await deps.runPush(false, (line) => log.push(line));
      const verdict = previewVerdict(plan);
      const warnings = check.outside.length > 0 ? [outsideWarning(check.outside)] : [];
      const canApply = verdict.canApply && errors === 0 && warnings.length === 0;
      lastPreview = { fingerprint, canApply: verdict.canApply && errors === 0, plan };
      return {
        status: 200,
        body: { stage: "preview", plan, counts: verdict.counts, reasons: verdict.reasons, warnings, canApply, log },
      };
    } catch (err) {
      return { status: 500, body: { errors: [err instanceof Error ? err.message : String(err)] } };
    } finally {
      running = false;
    }
  }

  async function apply(): Promise<ServiceReply> {
    if (running) return busy();
    running = true;
    try {
      const check = await checks();
      if (check.stop) return { status: 200, body: { stage: "apply", stopped: check.stop } };
      if (check.outside.length > 0) {
        return { status: 200, body: { stage: "apply", stopped: outsideWarning(check.outside) } };
      }
      const previewed = lastPreview;
      lastPreview = undefined; // one preview allows one apply
      if (!previewed?.canApply) {
        return { status: 200, body: { stage: "apply", stopped: "Run Preview first; Apply needs a clean preview (no refusals or conflicts)." } };
      }
      if (previewed.fingerprint !== deps.fingerprint()) {
        return { status: 200, body: { stage: "apply", stopped: "Content changed since the preview. Run Preview again." } };
      }

      const log: string[] = [];
      const errors: string[] = [];
      try {
        const result = await deps.runPush(true, (line) => log.push(line));
        if (result.errors > 0) errors.push(`${result.errors} error(s) while applying.`);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }

      // Whatever state.json now records is committed, even after a partial failure.
      const body: Record<string, unknown> = { stage: "apply", errors, log, plan: previewed.plan };
      const dirty = await git(["status", "--porcelain", "--", ...allowed]);
      if (dirty.code === 0 && dirty.stdout.trim() === "") {
        body.committed = false;
        body.note = "Nothing changed in content/ or .sync/state.json, so nothing was committed.";
        return { status: 200, body };
      }
      let message = buildCommitMessage(previewed.plan);
      if (errors.length > 0) message += `\n\nPartial push: ${errors.join(" ")}`;
      const added = await git(["add", "--", ...allowed]);
      // The pathspec keeps anything else that is staged out of this commit.
      const commit =
        added.code === 0
          ? await git(["commit", "-m", message, "--", ...allowed])
          : added;
      if (commit.code !== 0) {
        body.committed = false;
        errors.push(`git commit failed: ${(commit.stderr || commit.stdout).trim()}`);
        return { status: 200, body };
      }
      const hash = (await git(["rev-parse", "--short", "HEAD"])).stdout.trim();
      body.committed = true;
      body.commit = hash;
      const pushed = await git(["push"]);
      body.pushed = pushed.code === 0;
      body.pushOutput = (pushed.stderr || pushed.stdout).trim();
      if (pushed.code !== 0) {
        body.pushHelp = `The commit ${hash} is kept locally. Fix the problem above (if the remote moved, run \`git pull --rebase --autostash\`), then run \`git push\`.`;
      }
      return { status: 200, body };
    } catch (err) {
      return { status: 500, body: { errors: [err instanceof Error ? err.message : String(err)] } };
    } finally {
      running = false;
    }
  }

  return { preview, apply };
}

export type PushService = ReturnType<typeof createPushService>;

/** Hash of every file under the given paths (content/ and the state file). */
export function fingerprintPaths(cwd: string, paths: string[]): string {
  const hash = createHash("sha256");
  const walk = (rel: string) => {
    const full = path.join(cwd, rel);
    let info;
    try {
      info = statSync(full);
    } catch {
      hash.update(`missing:${rel}\n`);
      return;
    }
    if (info.isDirectory()) {
      for (const name of readdirSync(full).sort()) walk(path.posix.join(rel, name));
    } else {
      hash.update(`${rel}\n`).update(readFileSync(full)).update("\n");
    }
  };
  for (const rel of paths) walk(rel);
  return hash.digest("hex");
}

export function execGit(cwd: string): Git {
  return (args) =>
    new Promise((resolve) => {
      execFile(
        "git",
        args,
        { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, maxBuffer: 10 * 1024 * 1024 },
        (error, stdout, stderr) => {
          const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
          resolve({ code, stdout, stderr: stderr || (error && code !== 0 ? error.message : "") });
        },
      );
    });
}

/** The real thing: this checkout, the real store through adminRequest. */
export async function defaultPushService(contentRoot: string, cwd = process.cwd()): Promise<PushService> {
  const { adminRequest } = await import("../lib/admin");
  const { runPush } = await import("../sync/push");
  const rel = path.relative(cwd, path.resolve(cwd, contentRoot)).split(path.sep).join("/");
  const allowed = [`${rel}/`, ".sync/state.json"];
  return createPushService({
    git: execGit(cwd),
    runPush: (apply, log) => runPush({ apply, contentRoot }, adminRequest, log),
    fingerprint: () => fingerprintPaths(cwd, allowed),
    allowed,
  });
}
