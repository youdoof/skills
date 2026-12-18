import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const SESSION_ENV = { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-5e6f-7a8b-9c0d-ffffffffffff" };

void test("comment -m appends a Comments section at the end of the body", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      body: "## What to build\n\nTurn the soil.\n",
    }),
  });
  const result = await pocket(["comment", "1", "-m", "Soil is clay here."], {
    cwd: root,
    env: SESSION_ENV,
    gitName: "Pat Doe",
    now: new Date("2026-12-18T12:34:56Z"),
  });
  assert.deepEqual(result, { stdout: "commented 01 (Pat Doe [a1b2c3d4])\n", stderr: "", code: 0 });
  assert.equal(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    "# Dig the beds\n" +
      "\n" +
      "Status: open\n" +
      "Blocked by: none\n" +
      "Created: 2026-12-01\n" +
      "\n" +
      "## What to build\n\nTurn the soil.\n" +
      "\n" +
      "## Comments\n" +
      "\n" +
      "### Pat Doe [a1b2c3d4] 2026-12-18T12:34Z\n" +
      "\n" +
      "Soil is clay here.\n",
  );
});

void test("a second comment appends after the first; entries are never rewritten", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      body:
        "## What to build\n\nTurn the soil.\n\n## Comments\n\n" +
        "### Sam Roe [e5f6a7b8] 2026-12-17T08:00Z\n\nFirst note.\n",
    }),
  });
  const result = await pocket(["comment", "1", "-m", "Second note.\n\nTwo paragraphs."], {
    cwd: root,
    env: SESSION_ENV,
    gitName: "Pat Doe",
  });
  assert.equal(result.code, 0);
  assert.equal(
    readFileSync(join(root, "issues/01-dig-beds.md"), "utf8"),
    "# Dig the beds\n\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\n" +
      "## What to build\n\nTurn the soil.\n\n## Comments\n\n" +
      "### Sam Roe [e5f6a7b8] 2026-12-17T08:00Z\n\nFirst note.\n\n" +
      "### Pat Doe [a1b2c3d4] 2026-12-18T12:00Z\n\nSecond note.\n\nTwo paragraphs.\n",
  );
});

void test("on a closed ticket, Comments is created after the Answer section", async (t) => {
  const root = tree(t, {
    "issues/03-pick-seeds.md": ticket({
      title: "Pick seeds",
      type: "grilling",
      status: "resolved",
      body: "## Question\n\nWhich seeds?\n\n## Answer\n\nBeans.\n\n## Notes\n\nKept by hand.\n",
    }),
  });
  const result = await pocket(["comment", "3", "-m", "Beans sprouted.", "--as", "bot-7"], {
    cwd: root,
    gitName: "Pat Doe",
  });
  assert.deepEqual(result, { stdout: "commented 03 (Pat Doe [bot-7])\n", stderr: "", code: 0 });
  assert.equal(
    readFileSync(join(root, "issues/03-pick-seeds.md"), "utf8"),
    "# Pick seeds\n\nType: grilling\nStatus: resolved\nBlocked by: none\n" +
      "Created: 2026-12-01\nClosed: 2026-12-10\n\n" +
      "## Question\n\nWhich seeds?\n\n## Answer\n\nBeans.\n\n" +
      "## Comments\n\n### Pat Doe [bot-7] 2026-12-18T12:00Z\n\nBeans sprouted.\n\n" +
      "## Notes\n\nKept by hand.\n",
  );
});

void test("an existing Comments section followed by another section gets the entry at its end", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({
      title: "A",
      body: "Body.\n\n## Comments\n\n### Sam Roe [e5f6a7b8] 2026-12-17T08:00Z\n\nOld.\n\n## Later\n\nText.",
    }),
  });
  await pocket(["comment", "1", "-m", "New.", "--as", "bot-7"], { cwd: root });
  assert.equal(
    readFileSync(join(root, "issues/01-a.md"), "utf8"),
    "# A\n\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\n" +
      "Body.\n\n## Comments\n\n### Sam Roe [e5f6a7b8] 2026-12-17T08:00Z\n\nOld.\n\n" +
      "### - [bot-7] 2026-12-18T12:00Z\n\nNew.\n\n## Later\n\nText.",
  );
});

void test("without -m the text comes from stdin", async (t) => {
  const root = tree(t, { "issues/01-a.md": ticket({ title: "A", body: "Body.\n" }) });
  const result = await pocket(["comment", "1", "--as", "bot-7"], {
    cwd: root,
    stdin: "From a pipe.\n\n",
  });
  assert.equal(result.stdout, "commented 01 (- [bot-7])\n");
  assert.equal(
    readFileSync(join(root, "issues/01-a.md"), "utf8"),
    "# A\n\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\n" +
      "Body.\n\n## Comments\n\n### - [bot-7] 2026-12-18T12:00Z\n\nFrom a pipe.\n",
  );
});

void test("empty text is refused and the tree is byte-identical", async (t) => {
  const root = tree(t, { "issues/01-a.md": ticket({ title: "A" }) });
  const before = treeDigest(root);
  const empty = await pocket(["comment", "1", "--as", "bot-7"], { cwd: root, stdin: " \n" });
  assert.deepEqual(empty, {
    stdout: "",
    stderr: 'pocket: comment 1: empty comment\ntry: pocket comment 1 -m "<text>"\n',
    code: 2,
  });
  const blank = await pocket(["comment", "1", "-m", "", "--as", "bot-7"], { cwd: root });
  assert.equal(blank.code, 2);
  assert.equal(treeDigest(root), before);
});

void test("no claim is needed: a ticket another session holds still takes a comment", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A", claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z" }),
  });
  const result = await pocket(["comment", "1", "-m", "Looks stuck?"], {
    cwd: root,
    env: SESSION_ENV,
    gitName: "Pat Doe",
  });
  assert.equal(result.code, 0);
  assert.match(
    readFileSync(join(root, "issues/01-a.md"), "utf8"),
    /\nClaim: Sam Roe \[e5f6a7b8\] 2026-12-18T09:00Z\n[\s\S]*### Pat Doe \[a1b2c3d4\] 2026-12-18T12:00Z\n\nLooks stuck\?\n$/,
  );
});

void test("comment --json reports the changed file and action", async (t) => {
  const root = tree(t, { "issues/07-sow.md": ticket({ title: "Sow seeds" }) });
  const result = await pocket(["comment", "7", "-m", "Note.", "--json", "--as", "bot-7"], {
    cwd: root,
    gitName: "Pat Doe",
  });
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "comment",
    ok: true,
    warnings: [],
    ticket: 7,
    holder: { human: "Pat Doe", session: "bot-7" },
    changed: [{ file: "issues/07-sow.md", action: "commented" }],
  });
});

void test("an unparseable ticket is refused and the tree is byte-identical", async (t) => {
  const root = tree(t, { "issues/01-bad.md": "# Bad\nLabels: x\nStatus: open\n\nBody.\n" });
  const before = treeDigest(root);
  const result = await pocket(["comment", "1", "-m", "Hi", "--as", "bot-7"], { cwd: root });
  assert.equal(result.code, 1);
  assert.equal(
    result.stderr.split("\n")[0],
    "pocket: comment 1: issues/01-bad.md is unparseable: line 2: unknown key Labels",
  );
  assert.equal(treeDigest(root), before);
});

void test("a comment line that looks like a section or entry heading is refused", async (t) => {
  const root = tree(t, { "issues/01-a.md": ticket({ title: "A" }) });
  const before = treeDigest(root);
  const result = await pocket(["comment", "1", "-m", "ok\n## Sneaky", "--as", "bot-7"], {
    cwd: root,
  });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: comment 1: comment text has a heading line (## Sneaky); headings would split the entry\n" +
      'try: pocket comment 1 -m "<text without # headings>"\n',
    code: 2,
  });
  assert.equal(treeDigest(root), before);
});
