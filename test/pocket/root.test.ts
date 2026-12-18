import assert from "node:assert/strict";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

void test("a bare list outside any effort prints one line per effort under the nearest .scratch/", async (t) => {
  const root = tree(t, {
    ".scratch/alpha/map.md": "# Alpha\n",
    ".scratch/alpha/issues/01-a.md": ticket({ title: "A", type: "task" }),
    ".scratch/alpha/issues/02-b.md": ticket({
      title: "B",
      claim: "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z",
    }),
    ".scratch/alpha/issues/03-c.md": ticket({ title: "C", status: "resolved" }),
    ".scratch/beta/spec.md": "# Beta\n",
    ".scratch/beta/issues/01-x.md": ticket({ title: "X", blockedBy: "02" }),
    ".scratch/beta/issues/02-y.md": ticket({ title: "Y", role: "needs-triage" }),
    "src/readme.txt": "",
  });
  const result = await pocket(["list"], { cwd: join(root, "src") });
  assert.deepEqual(result, {
    stdout:
      "alpha  open 2  frontier 1  claimed 1  map\n" +
      "beta   open 2  frontier 0  claimed 0  spec\n",
    stderr: "",
    code: 0,
  });
});

void test("a per-effort command outside any effort is refused with the summary of efforts", async (t) => {
  const root = tree(t, {
    ".scratch/done/issues/01-a.md": ticket({ title: "A", status: "resolved" }),
    ".scratch/live/map.md": "# Live\n",
    ".scratch/live/spec.md": "# Live\n",
    ".scratch/live/issues/01-a.md": ticket({ title: "A", type: "task" }),
    "src/readme.txt": "",
  });
  const result = await pocket(["frontier"], { cwd: join(root, "src") });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: frontier: no effort holds the current directory\n" +
      "try: pocket -e <effort> frontier\n" +
      `efforts under ${join(root, ".scratch")}:\n` +
      "  live  open 1  frontier 1  claimed 0  map spec\n" +
      "  done  open 0  frontier 0  claimed 0  -\n",
    code: 1,
  });
});

void test("with no git repo and no .scratch/ above the cwd, the error says try: pocket -e <path>", async (t) => {
  const root = tree(t, { "loose/readme.txt": "" });
  const result = await pocket(["list"], { cwd: join(root, "loose") });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: list: no effort holds the current directory, and no tracker root was found\n" +
      "try: pocket -e <path> list\n",
    code: 1,
  });
});

void test("in a git repo the root is .scratch/ at the top level, not a nearer .scratch/", async (t) => {
  const root = tree(t, {
    "repo/.git/HEAD": "ref: refs/heads/main\n",
    "repo/.scratch/alpha/map.md": "# Alpha\n",
    "repo/pkg/.scratch/decoy/map.md": "# Decoy\n",
    "repo/pkg/src/readme.txt": "",
  });
  const result = await pocket(["list"], { cwd: join(root, "repo/pkg/src") });
  assert.equal(result.stdout, "alpha  open 0  frontier 0  claimed 0  map\n");
});

/** A main worktree at `repo/` and a linked worktree at `wt/`, as git lays them out. */
function worktrees(t: Parameters<typeof tree>[0], extra: Record<string, string> = {}): string {
  return tree(t, {
    "repo/.git/HEAD": "ref: refs/heads/main\n",
    "repo/.git/worktrees/wt/commondir": "../..\n",
    "repo/.git/worktrees/wt/HEAD": "ref: refs/heads/side\n",
    "repo/.scratch/alpha/map.md": "# Alpha\n",
    "repo/.scratch/alpha/issues/01-a.md": ticket({ title: "Shared", type: "task" }),
    "wt/.git": "gitdir: ../repo/.git/worktrees/wt\n",
    "wt/src/readme.txt": "",
    ...extra,
  });
}

void test("a linked worktree resolves to the main worktree's root", async (t) => {
  const root = worktrees(t);
  const result = await pocket(["list"], { cwd: join(root, "wt/src") });
  assert.equal(result.stdout, "alpha  open 1  frontier 1  claimed 0  map\n");
  const named = await pocket(["frontier", "-e", "alpha"], { cwd: join(root, "wt/src") });
  assert.equal(named.stdout, "01  task  Shared\n");
});

void test("an unreadable main worktree falls back to the nearest .scratch/ without guessing", async (t) => {
  const root = tree(t, {
    "store/bare.git/HEAD": "ref: refs/heads/main\n",
    "store/bare.git/worktrees/wt/commondir": "../..\n",
    "store/.scratch/guess/map.md": "# Guess\n",
    ".scratch/near/map.md": "# Near\n",
    "wt/.git": "gitdir: ../store/bare.git/worktrees/wt\n",
    "wt/src/readme.txt": "",
  });
  const result = await pocket(["list"], { cwd: join(root, "wt/src") });
  assert.equal(result.stdout, "near  open 0  frontier 0  claimed 0  map\n");
  const missing = await pocket(["list"], {
    cwd: join(worktrees(t, { "wt/.git": "gitdir: ../gone/.git/worktrees/wt\n" }), "wt/src"),
  });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /no tracker root was found/);
});

void test("POCKET_ROOT overrides the root; a relative value resolves against the git top level", async (t) => {
  const root = tree(t, {
    "repo/.git/HEAD": "ref: refs/heads/main\n",
    "repo/.scratch/default/map.md": "# Default\n",
    "repo/plans/chosen/map.md": "# Chosen\n",
    "repo/plans/chosen/issues/01-a.md": ticket({ title: "Chosen one", type: "task" }),
    "repo/src/deep/readme.txt": "",
    "away/picked/spec.md": "# Picked\n",
  });
  const cwd = join(root, "repo/src/deep");
  const relative = { POCKET_ROOT: "plans" };
  assert.equal(
    (await pocket(["list"], { cwd, env: relative })).stdout,
    "chosen  open 1  frontier 1  claimed 0  map\n",
  );
  assert.equal(
    (await pocket(["frontier", "-e", "chosen"], { cwd, env: relative })).stdout,
    "01  task  Chosen one\n",
  );
  assert.equal((await pocket(["show", "1", "-e", "chosen"], { cwd, env: relative })).code, 0);
  assert.equal((await pocket(["check", "-e", "chosen"], { cwd, env: relative })).code, 0);
  assert.equal((await pocket(["check", "chosen"], { cwd, env: relative })).code, 0);
  const claimed = await pocket(["claim", "1", "-e", "chosen", "--as", "bot-7"], {
    cwd,
    env: relative,
  });
  assert.equal(claimed.code, 0, claimed.stderr);
  const commented = await pocket(["comment", "1", "-e", "chosen", "-m", "note", "--as", "bot-7"], {
    cwd,
    env: relative,
  });
  assert.equal(commented.code, 0, commented.stderr);
  const created = await pocket(["new", "Second", "-e", "chosen"], {
    cwd,
    env: relative,
    stdin: "",
  });
  assert.equal(created.code, 0, created.stderr);
  const set = await pocket(["set", "2", "-e", "chosen", "--blocked-by", "1"], {
    cwd,
    env: relative,
  });
  assert.equal(set.code, 0, set.stderr);
  const absolute = { POCKET_ROOT: join(root, "away") };
  assert.equal(
    (await pocket(["frontier"], { cwd, env: absolute })).stderr,
    "pocket: frontier: no effort holds the current directory\n" +
      "try: pocket -e <effort> frontier\n" +
      `efforts under ${join(root, "away")}:\n` +
      "  picked  open 0  frontier 0  claimed 0  spec\n",
  );
});

void test("discovery finds efforts at any depth, never nested, named by their path under the root", async (t) => {
  const root = tree(t, {
    ".scratch/top/map.md": "# Top\n",
    ".scratch/top/inner/issues/01-a.md": ticket({ title: "Nested, not an effort of its own" }),
    ".scratch/group/sub/deep/spec.md": "# Deep\n",
    ".scratch/group/notes.md": "not an effort\n",
    ".scratch/.hidden/map.md": "# Hidden\n",
    ".scratch/node_modules/pkg/map.md": "# Package\n",
    ".scratch/research/readme.md": "plain directory\n",
    "outside/linked/map.md": "# Linked\n",
    "src/readme.txt": "",
  });
  symlinkSync(join(root, "outside/linked"), join(root, ".scratch/link"));
  const result = await pocket(["list"], { cwd: join(root, "src") });
  assert.equal(
    result.stdout,
    "group/sub/deep  open 0  frontier 0  claimed 0  spec\n" +
      "top             open 0  frontier 0  claimed 0  map\n",
  );
  assert.equal(
    (await pocket(["list", "--json", "-e", "group/sub/deep"], { cwd: join(root, "src") })).code,
    0,
  );
  const partial = await pocket(["frontier", "-e", "deep"], { cwd: join(root, "src") });
  assert.equal(partial.code, 1);
  assert.match(partial.stderr, /^pocket: frontier: not an effort: deep\n/);
});

void test("an effort found by walking up but outside the root works and is left out of the summary", async (t) => {
  const root = tree(t, {
    ".scratch/inside/map.md": "# Inside\n",
    "elsewhere/stray/issues/01-a.md": ticket({ title: "Stray", type: "task" }),
    "src/readme.txt": "",
  });
  const stray = join(root, "elsewhere/stray");
  assert.equal((await pocket(["frontier"], { cwd: stray })).stdout, "01  task  Stray\n");
  const listed = JSON.parse((await pocket(["list", "--json"], { cwd: stray })).stdout) as {
    effort: string;
  };
  assert.equal(listed.effort, stray);
  const inside = JSON.parse(
    (await pocket(["list", "--json"], { cwd: join(root, ".scratch/inside") })).stdout,
  ) as { effort: string };
  assert.equal(inside.effort, "inside");
  assert.equal(
    (await pocket(["list"], { cwd: join(root, "src") })).stdout,
    "inside  open 0  frontier 0  claimed 0  map\n",
  );
});
