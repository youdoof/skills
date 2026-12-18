import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const SESSION_ENV = { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-5e6f-7a8b-9c0d-ffffffffffff" };

void test("claim marks an unclaimed ticket with the Holder and a minute timestamp", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      role: "ready-for-agent",
      body: "## What to build\n\nTurn the soil.\n",
    }),
  });
  const result = await pocket(["claim", "1"], {
    cwd: root,
    env: SESSION_ENV,
    gitName: "Pat Doe",
    now: new Date("2026-12-18T12:34:56Z"),
  });
  assert.deepEqual(result, {
    stdout: "claimed 01 (Pat Doe [a1b2c3d4])\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    "# Dig the beds\n" +
      "\n" +
      "Role: ready-for-agent\n" +
      "Status: open\n" +
      "Blocked by: none\n" +
      "Claim: Pat Doe [a1b2c3d4] 2026-12-18T12:34Z\n" +
      "Created: 2026-12-01\n" +
      "\n" +
      "## What to build\n\nTurn the soil.\n",
  );
});

void test("re-claiming your own claim refreshes its timestamp", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Pat Doe [a1b2c3d4] 2026-12-17T08:00Z",
    }),
  });
  const result = await pocket(["claim", "01"], {
    cwd: root,
    env: SESSION_ENV,
    gitName: "Pat Doe",
    now: new Date("2026-12-18T12:00:00Z"),
  });
  assert.deepEqual(result, {
    stdout: "claimed 01 (Pat Doe [a1b2c3d4], refreshed)\n",
    stderr: "",
    code: 0,
  });
  assert.match(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    /\nClaim: Pat Doe \[a1b2c3d4\] 2026-12-18T12:00Z\n/,
  );
});

void test("--as supplies the session and an unset git name writes -", async (t) => {
  const root = tree(t, { "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }) });
  const result = await pocket(["claim", "1", "--as", "bot-7"], { cwd: root, env: SESSION_ENV });
  assert.equal(result.stdout, "claimed 01 (- [bot-7])\n");
  assert.match(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    /\nClaim: - \[bot-7\] 2026-12-18T12:00Z\n/,
  );
});

void test("with neither a session id nor --as, claim fails naming --as and writes nothing", async (t) => {
  const root = tree(t, { "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }) });
  const before = treeDigest(root);
  const result = await pocket(["claim", "1"], { cwd: root, gitName: "Pat Doe" });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: claim: no session: CLAUDE_CODE_SESSION_ID is unset; pass --as <name>\n" +
      "try: pocket claim 1 --as <name>\n",
    code: 2,
  });
  assert.equal(treeDigest(root), before);
});

void test("a ticket another session holds is refused and the tree is byte-identical", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
  });
  const before = treeDigest(root);
  const result = await pocket(["claim", "1"], { cwd: root, env: SESSION_ENV, gitName: "Pat Doe" });
  assert.equal(result.code, 1);
  assert.equal(
    result.stderr.split("\n")[0],
    "pocket: claim 1: claimed by Sam Roe [e5f6a7b8] 3h ago",
  );
  assert.equal(treeDigest(root), before);
});

void test("claim --json reports the changed file and action", async (t) => {
  const root = tree(t, { "issues/07-sow.md": ticket({ title: "Sow seeds" }) });
  const result = await pocket(["claim", "7", "--json", "--as", "bot-7"], {
    cwd: root,
    gitName: "Pat Doe",
  });
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "claim",
    ok: true,
    warnings: [],
    ticket: 7,
    holder: { human: "Pat Doe", session: "bot-7" },
    refreshed: false,
    displaced: null,
    changed: [{ file: "issues/07-sow.md", action: "claimed" }],
  });
});

void test("a claimed ticket drops off the frontier", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }),
    "issues/02-sow.md": ticket({ title: "Sow seeds" }),
  });
  await pocket(["claim", "1", "--as", "bot-7"], { cwd: root });
  assert.equal((await pocket(["frontier"], { cwd: root })).stdout, "02  -  Sow seeds\n");
});

void test("the write is canonical: Blocked by ascending, deduplicated and padded; the body untouched", async (t) => {
  const root = tree(t, {
    "issues/05-water.md":
      "# Water the beds  \nType: task\nStatus: open\nBlocked by: 4, 1, 4\n\nBody line\n\n## Notes\nno trailing newline",
    "issues/01-a.md": ticket({ title: "A", status: "resolved" }),
    "issues/04-b.md": ticket({ title: "B", status: "resolved" }),
  });
  const result = await pocket(["claim", "5", "--as", "bot-7"], { cwd: root, gitName: "Pat Doe" });
  assert.equal(result.code, 0);
  assert.equal(
    readFileSync(join(root, "issues/05-water.md"), "utf8"),
    "# Water the beds\nType: task\nStatus: open\nBlocked by: 01, 04\n" +
      "Claim: Pat Doe [bot-7] 2026-12-18T12:00Z\n\nBody line\n\n## Notes\nno trailing newline",
  );
});

void test("a write that would leave an invalid ticket is refused before touching disk", async (t) => {
  const root = tree(t, {
    "issues/01-odd.md": ticket({ title: "Odd", closed: "2026-12-10" }),
  });
  const before = treeDigest(root);
  const result = await pocket(["claim", "1", "--as", "bot-7"], { cwd: root });
  assert.equal(result.code, 1);
  assert.equal(
    result.stderr,
    "pocket: claim 1: refusing to write issues/01-odd.md: Closed must be set exactly when not open\n" +
      "try: pocket check\n",
  );
  assert.equal(treeDigest(root), before);
});

void test("claiming a closed ticket is refused", async (t) => {
  const root = tree(t, { "issues/01-done.md": ticket({ title: "Done", status: "resolved" }) });
  const before = treeDigest(root);
  const result = await pocket(["claim", "1", "--as", "bot-7"], { cwd: root });
  assert.equal(result.code, 1);
  assert.equal(result.stderr.split("\n")[0], "pocket: claim 1: ticket is resolved");
  assert.equal(treeDigest(root), before);
});

void test("claim addresses a ticket by number or by path; an unknown one is refused", async (t) => {
  const root = tree(t, { "issues/01-a.md": ticket({ title: "A" }) });
  const before = treeDigest(root);
  const missing = await pocket(["claim", "9", "--as", "bot-7"], { cwd: root });
  assert.equal(missing.code, 1);
  assert.equal(missing.stderr.split("\n")[0], "pocket: claim 9: no such ticket in this effort");
  const bad = await pocket(["claim", "x1", "--as", "bot-7"], { cwd: root });
  assert.equal(bad.code, 1);
  assert.equal(treeDigest(root), before);
  const byPath = await pocket(["claim", "issues/01-a.md", "--as", "bot-7"], { cwd: root });
  assert.equal(byPath.stdout, "claimed 01 (- [bot-7])\n");
});

void test("another Holder's claim is refused naming them, its age and the --take-over command", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Pat Doe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
  });
  const before = treeDigest(root);
  const result = await pocket(["claim", "1"], { cwd: root, env: SESSION_ENV, gitName: "Pat Doe" });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: claim 1: claimed by Pat Doe [e5f6a7b8] 3h ago\n" +
      "try: pocket claim 1 --take-over\n",
    code: 1,
  });
  assert.equal(treeDigest(root), before);
});

void test("only the session is compared: a different human with your session refreshes the claim", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Someone Else [a1b2c3d4] 2026-12-18T09:00Z",
    }),
  });
  const result = await pocket(["claim", "1"], { cwd: root, env: SESSION_ENV, gitName: "Pat Doe" });
  assert.equal(result.stdout, "claimed 01 (Pat Doe [a1b2c3d4], refreshed)\n");
});

void test("claim --take-over replaces another Holder's claim and reports who was displaced", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Pat Doe [e5f6a7b8] 2026-12-16T09:00Z",
    }),
  });
  const result = await pocket(["claim", "1", "--take-over"], {
    cwd: root,
    env: SESSION_ENV,
    gitName: "Pat Doe",
  });
  assert.deepEqual(result, {
    stdout: "claimed 01 (Pat Doe [a1b2c3d4]; displaced Pat Doe [e5f6a7b8], claimed 2d ago)\n",
    stderr: "",
    code: 0,
  });
  assert.match(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    /\nClaim: Pat Doe \[a1b2c3d4\] 2026-12-18T12:00Z\n/,
  );
});

void test("claim --take-over --json reports the displaced claim; an ordinary claim reports null", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A", claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z" }),
    "issues/02-b.md": ticket({ title: "B" }),
  });
  const taken = JSON.parse(
    (await pocket(["claim", "1", "--take-over", "--json", "--as", "bot-7"], { cwd: root })).stdout,
  ) as Record<string, unknown>;
  assert.deepEqual(taken["displaced"], {
    human: "Sam Roe",
    session: "e5f6a7b8",
    time: "2026-12-18T09:00Z",
    age: "3h",
  });
  const plain = JSON.parse(
    (await pocket(["claim", "2", "--take-over", "--json", "--as", "bot-7"], { cwd: root })).stdout,
  ) as Record<string, unknown>;
  assert.equal(plain["displaced"], null);
});

void test("claiming a blocked or needs-triage ticket succeeds with a warning", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base" }),
    "issues/02-blocked.md": ticket({ title: "Blocked", blockedBy: "01, 09" }),
    "issues/03-vague.md": ticket({ title: "Vague", role: "needs-triage" }),
  });
  const blocked = await pocket(["claim", "2", "--as", "bot-7"], { cwd: root });
  assert.deepEqual(blocked, {
    stdout: "claimed 02 (- [bot-7])\n",
    stderr: "warning: 02 is blocked (waits on 01, 09); claimed past the frontier\n",
    code: 0,
  });
  const triage = await pocket(["claim", "3", "--as", "bot-7"], { cwd: root });
  assert.deepEqual(triage, {
    stdout: "claimed 03 (- [bot-7])\n",
    stderr: "warning: 03 is needs-triage; claimed past the frontier\n",
    code: 0,
  });
});

void test("claims never expire: a year-old claim still blocks claim and frontier, its age shown", async (t) => {
  const root = tree(t, {
    "issues/01-old.md": ticket({ title: "Old", claim: "Sam Roe [e5f6a7b8] 2025-12-18T12:00Z" }),
    "issues/02-next.md": ticket({ title: "Next", blockedBy: "01" }),
  });
  const claim = await pocket(["claim", "1", "--as", "bot-7"], { cwd: root });
  assert.equal(claim.code, 1);
  assert.equal(
    claim.stderr.split("\n")[0],
    "pocket: claim 1: claimed by Sam Roe [e5f6a7b8] 365d ago",
  );
  assert.equal(
    (await pocket(["frontier"], { cwd: root })).stdout,
    "nothing takeable: 01 claimed by Sam Roe [e5f6a7b8] 365d ago; " +
      "02 waits on 01 (claimed by Sam Roe [e5f6a7b8] 365d ago)\n",
  );
  assert.equal(
    (await pocket(["show", "1"], { cwd: root })).stdout.split("\n")[0],
    "01  claimed by Sam Roe [e5f6a7b8] 365d ago",
  );
});
