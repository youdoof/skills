import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const SESSION_ENV = { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-5e6f-7a8b-9c0d-ffffffffffff" };

void test("release drops your own claim and prints released <N>", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      role: "ready-for-agent",
      claim: "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z",
    }),
  });
  const result = await pocket(["release", "1"], { cwd: root, env: SESSION_ENV });
  assert.deepEqual(result, { stdout: "released 01\n", stderr: "", code: 0 });
  assert.equal(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    ticket({ title: "Dig the beds", role: "ready-for-agent" }),
  );
  assert.equal(
    (await pocket(["frontier"], { cwd: root })).stdout,
    "01  ready-for-agent  Dig the beds\n",
  );
});

void test("releasing another Holder's claim is refused naming them, its age and --take-over", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
  });
  const before = treeDigest(root);
  const result = await pocket(["release", "1"], { cwd: root, env: SESSION_ENV });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: release 1: claimed by Sam Roe [e5f6a7b8] 3h ago\n" +
      "try: pocket release 1 --take-over\n",
    code: 1,
  });
  assert.equal(treeDigest(root), before);
});

void test("release --take-over drops another Holder's claim and says whose it was", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
  });
  const result = await pocket(["release", "1", "--take-over"], { cwd: root, env: SESSION_ENV });
  assert.deepEqual(result, {
    stdout: "released 01 (was Sam Roe [e5f6a7b8], claimed 3h ago)\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    ticket({ title: "Dig the beds" }),
  );
});

void test("releasing an unclaimed ticket is refused and writes nothing", async (t) => {
  const root = tree(t, { "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }) });
  const before = treeDigest(root);
  const result = await pocket(["release", "1", "--take-over"], { cwd: root, env: SESSION_ENV });
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: release 1: ticket is not claimed\ntry: pocket show 01\n",
    code: 1,
  });
  assert.equal(treeDigest(root), before);
});

void test("release without a session or --as fails naming --as", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A", claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z" }),
  });
  const result = await pocket(["release", "1"], { cwd: root });
  assert.equal(result.code, 2);
  assert.equal(result.stderr.split("\n")[1], "try: pocket release 1 --as <name>");
});

void test("release --json reports the released claim and the changed file", async (t) => {
  const root = tree(t, {
    "issues/07-sow.md": ticket({ title: "Sow", claim: "Pat Doe [bot-7] 2026-12-18T11:00Z" }),
  });
  const result = await pocket(["release", "7", "--json", "--as", "bot-7"], { cwd: root });
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "release",
    ok: true,
    warnings: [],
    ticket: 7,
    released: { human: "Pat Doe", session: "bot-7", time: "2026-12-18T11:00Z", age: "1h" },
    tookOver: false,
    changed: [{ file: "issues/07-sow.md", action: "released" }],
  });
});
