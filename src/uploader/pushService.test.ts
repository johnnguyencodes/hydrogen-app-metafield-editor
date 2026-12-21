import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PlanEntry, PushResult } from "../sync/push";
import { createPushService, execGit, fingerprintPaths } from "./pushService";

let root: string;
const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

const entry = (action: PlanEntry["action"], handle = "a"): PlanEntry => ({
  key: `photo:${handle}`,
  type: "photo",
  handle,
  action,
});

function setup() {
  const bare = path.join(root, "remote.git");
  const work = path.join(root, "work");
  execFileSync("git", ["init", "--bare", "-b", "main", bare], { stdio: "pipe" });
  execFileSync("git", ["clone", bare, work], { stdio: "pipe" });
  sh(work, "config", "user.email", "t@example.com");
  sh(work, "config", "user.name", "T");
  mkdirSync(path.join(work, "content"));
  mkdirSync(path.join(work, ".sync"));
  writeFileSync(path.join(work, "content/a.md"), "one\n");
  writeFileSync(path.join(work, ".sync/state.json"), "{}\n");
  writeFileSync(path.join(work, "other.txt"), "x\n");
  sh(work, "add", ".");
  sh(work, "commit", "-m", "init");
  sh(work, "push", "-u", "origin", "main");
  return { bare, work };
}

function service(
  work: string,
  plan: PlanEntry[],
  hooks: { onApply?: () => void; applyThrows?: string } = {},
) {
  const calls: boolean[] = [];
  const allowed = ["content/", ".sync/state.json"];
  const svc = createPushService({
    git: execGit(work),
    allowed,
    fingerprint: () => fingerprintPaths(work, allowed),
    runPush: async (apply): Promise<PushResult> => {
      calls.push(apply);
      if (apply) {
        writeFileSync(path.join(work, ".sync/state.json"), '{"v":1}\n');
        hooks.onApply?.();
        if (hooks.applyThrows) throw new Error(hooks.applyThrows);
      }
      return { errors: 0, plan };
    },
  });
  return { svc, calls };
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "push-service-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("preview", () => {
  it("returns plan and canApply for a clean checkout", async () => {
    const { work } = setup();
    const { svc, calls } = service(work, [entry("update")]);
    const r = await svc.preview();
    expect(r.body).toMatchObject({ canApply: true, counts: { update: 1 } });
    expect(calls).toEqual([false]);
  });

  it("blocks apply when the plan has a refusal", async () => {
    const { work } = setup();
    const { svc } = service(work, [entry("update"), entry("refuse", "b")]);
    const r = await svc.preview();
    expect(r.body.canApply).toBe(false);
    expect(r.body.reasons).toEqual(["photo:b: admin changed; run pull"]);
  });

  it("stops when not on main", async () => {
    const { work } = setup();
    sh(work, "checkout", "-b", "feature");
    const { svc, calls } = service(work, [entry("update")]);
    const r = await svc.preview();
    expect(String(r.body.stopped)).toContain("not main");
    expect(calls).toEqual([]);
  });

  it("stops when behind origin/main and tells John to pull", async () => {
    const { bare, work } = setup();
    const other = path.join(root, "other");
    execFileSync("git", ["clone", bare, other], { stdio: "ignore" });
    sh(other, "config", "user.email", "t@example.com");
    sh(other, "config", "user.name", "T");
    writeFileSync(path.join(other, "new.txt"), "n\n");
    sh(other, "add", ".");
    sh(other, "commit", "-m", "remote work");
    sh(other, "push");
    const { svc, calls } = service(work, [entry("update")]);
    const r = await svc.preview();
    expect(String(r.body.stopped)).toContain("git pull --autostash");
    expect(calls).toEqual([]);
  });

  it("warns and blocks apply for changes outside content/ and .sync/", async () => {
    const { work } = setup();
    writeFileSync(path.join(work, "other.txt"), "changed\n");
    const { svc } = service(work, [entry("update")]);
    const r = await svc.preview();
    expect(r.body.canApply).toBe(false);
    expect(String((r.body.warnings as string[])[0])).toContain("other.txt");
  });
});

describe("apply", () => {
  it("needs a preview first", async () => {
    const { work } = setup();
    const { svc, calls } = service(work, [entry("update")]);
    const r = await svc.apply();
    expect(String(r.body.stopped)).toContain("Run Preview first");
    expect(calls).toEqual([]);
  });

  it("commits content and state.json together and pushes", async () => {
    const { bare, work } = setup();
    const { svc, calls } = service(work, [entry("update", "a"), entry("skip", "z")]);
    await svc.preview();
    writeFileSync(path.join(work, "content/a.md"), "two\n");
    const stale = await svc.apply();
    expect(String(stale.body.stopped)).toContain("Content changed");

    sh(work, "checkout", "content/a.md");
    writeFileSync(path.join(work, "content/a.md"), "three\n");
    await svc.preview();
    const r = await svc.apply();
    expect(calls).toEqual([false, false, true]);
    expect(r.body).toMatchObject({ committed: true, pushed: true });
    const message = sh(work, "log", "-1", "--format=%B");
    expect(message).toContain("Push from gallery: 1 update");
    expect(message).toContain("- photo a (update)");
    expect(message).not.toContain("Co-Authored-By");
    expect(sh(work, "show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual([
      ".sync/state.json",
      "content/a.md",
    ]);
    expect(sh(bare, "log", "-1", "--format=%h")).toBe(r.body.commit);
  });

  it("applies once per preview", async () => {
    const { work } = setup();
    const { svc } = service(work, [entry("update")]);
    await svc.preview();
    await svc.apply();
    const again = await svc.apply();
    expect(String(again.body.stopped)).toContain("Run Preview first");
  });

  it("refuses to apply with uncommitted changes outside the allowed paths", async () => {
    const { work } = setup();
    const { svc, calls } = service(work, [entry("update")]);
    await svc.preview();
    writeFileSync(path.join(work, "other.txt"), "dirty\n");
    const r = await svc.apply();
    expect(String(r.body.stopped)).toContain("other.txt");
    expect(calls).toEqual([false]);
  });

  it("never stages files outside content/ and state.json", async () => {
    const { work } = setup();
    const { svc } = service(work, [entry("update")], {
      onApply: () => writeFileSync(path.join(work, "content/b.md"), "new\n"),
    });
    writeFileSync(path.join(work, "content/a.md"), "edit\n");
    await svc.preview();
    const r = await svc.apply();
    expect(r.body.committed).toBe(true);
    expect(sh(work, "status", "--porcelain")).toBe("");
  });

  it("still commits and pushes state after a partial failure", async () => {
    const { bare, work } = setup();
    const { svc } = service(work, [entry("update")], { applyThrows: "upload failed" });
    await svc.preview();
    const r = await svc.apply();
    expect(r.body.errors).toEqual(["upload failed"]);
    expect(r.body).toMatchObject({ committed: true, pushed: true });
    expect(sh(bare, "log", "-1", "--format=%B")).toContain("Partial push: upload failed");
  });

  it("keeps the local commit and explains when git push fails", async () => {
    const { bare, work } = setup();
    const { svc } = service(work, [entry("update")]);
    await svc.preview();
    // The remote refuses the push (as when it has moved on).
    const hook = path.join(bare, "hooks/pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho rejected-by-test >&2\nexit 1\n", { mode: 0o755 });
    const r = await svc.apply();
    expect(r.body).toMatchObject({ committed: true, pushed: false });
    expect(String(r.body.pushOutput)).toContain("rejected-by-test");
    expect(String(r.body.pushHelp)).toContain("kept locally");
    expect(sh(work, "log", "-1", "--format=%s")).toContain("Push from gallery");
  });

  it("says so when nothing changed on disk", async () => {
    const { work } = setup();
    const allowed = ["content/", ".sync/state.json"];
    const svc = createPushService({
      git: execGit(work),
      allowed,
      fingerprint: () => fingerprintPaths(work, allowed),
      runPush: async () => ({ errors: 0, plan: [entry("update")] }),
    });
    await svc.preview();
    const r = await svc.apply();
    expect(r.body.committed).toBe(false);
  });
});

describe("lock", () => {
  it("rejects a second click while one is running", async () => {
    const { work } = setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const allowed = ["content/", ".sync/state.json"];
    const svc = createPushService({
      git: execGit(work),
      allowed,
      fingerprint: () => "f",
      runPush: async () => {
        await gate;
        return { errors: 0, plan: [entry("update")] };
      },
    });
    const first = svc.preview();
    await new Promise((r) => setTimeout(r, 300));
    const second = await svc.preview();
    expect(second.status).toBe(409);
    expect(JSON.stringify(second.body)).toContain("already running");
    release();
    await first;
    expect((await svc.preview()).status).toBe(200);
  });
});
