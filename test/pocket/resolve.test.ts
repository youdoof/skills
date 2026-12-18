import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const SESSION_ENV = { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-5e6f-7a8b-9c0d-ffffffffffff" };
const MINE = "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z";

const read = (root: string, file: string): string => readFileSync(join(root, file), "utf8");

void test("resolve closes an implementation ticket you hold with the answer from stdin", async (t) => {
  const root = tree(t, {
    "spec.md": "# Garden\n",
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      role: "ready-for-agent",
      claim: MINE,
      body: "## What to build\n\nTwo beds.\n",
    }),
  });
  const result = await pocket(["resolve", "1"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Merged as abc1234.\n",
  });
  assert.deepEqual(result, { stdout: "resolved 01\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/01-dig-beds.md"),
    "# Dig the beds\n\nStatus: resolved\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-18\n\n" +
      "## What to build\n\nTwo beds.\n\n## Answer\n\nMerged as abc1234.\n",
  );
});

const MAP =
  "# Garden\n\n## Destination\n\nA vegetable garden.\n\n" +
  "## Decisions so far\n\n- [Where the beds go](issues/01-bed-site.md): along the south fence\n\n" +
  "## Not yet specified\n\n- Watering\n";

void test("resolve --gist on a Decision ticket appends the map's Decisions-so-far line and unblocks dependents", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/01-bed-site.md": ticket({
      title: "Where the beds go",
      type: "research",
      status: "resolved",
    }),
    "issues/02-soil.md": ticket({
      title: "Which soil mix?",
      type: "grilling",
      claim: MINE,
      body: "## Question\n\nWhich mix?\n",
    }),
    "issues/03-fill-beds.md": ticket({ title: "Fill the beds", type: "task", blockedBy: "02" }),
  });
  const result = await pocket(
    ["resolve", "2", "--gist", "two parts loam to one compost", "--json"],
    {
      cwd: root,
      env: SESSION_ENV,
      stdin: "Two parts loam, one part compost.\n\nCheaper than bagged mix.\n",
    },
  );
  assert.equal(result.code, 0, result.stderr);
  const envelope = JSON.parse(result.stdout) as Record<string, unknown>;
  assert.deepEqual(envelope["changed"], [
    { file: "issues/02-soil.md", action: "resolved" },
    { file: "map.md", action: "decision-added" },
  ]);
  assert.equal(
    envelope["decision"],
    "- [Which soil mix?](issues/02-soil.md): two parts loam to one compost",
  );
  assert.equal(
    read(root, "issues/02-soil.md"),
    "# Which soil mix?\n\nType: grilling\nStatus: resolved\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-18\n\n" +
      "## Question\n\nWhich mix?\n\n## Answer\n\nTwo parts loam, one part compost.\n\nCheaper than bagged mix.\n",
  );
  assert.equal(
    read(root, "map.md"),
    "# Garden\n\n## Destination\n\nA vegetable garden.\n\n" +
      "## Decisions so far\n\n- [Where the beds go](issues/01-bed-site.md): along the south fence\n" +
      "- [Which soil mix?](issues/02-soil.md): two parts loam to one compost\n\n" +
      "## Not yet specified\n\n- Watering\n",
  );
  assert.equal((await pocket(["frontier"], { cwd: root })).stdout, "03  task  Fill the beds\n");
});

void test("the text receipt reads resolved <N>; map: +1 decision", async (t) => {
  const root = tree(t, {
    "map.md": "# Garden\n\n## Decisions so far\n",
    "issues/02-soil.md": ticket({ title: "Which soil mix?", type: "grilling" }),
  });
  const result = await pocket(["resolve", "2", "--gist", "loam"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Loam.\n",
  });
  assert.deepEqual(result, { stdout: "resolved 02; map: +1 decision\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "map.md"),
    "# Garden\n\n## Decisions so far\n\n- [Which soil mix?](issues/02-soil.md): loam\n",
  );
});

void test("resolve reads --answer-file and puts ## Answer before an existing ## Comments", async (t) => {
  const root = tree(t, {
    "answer.txt": "Done in abc1234.\n",
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      body: "## What to build\n\nTwo beds.\n\n## Comments\n\n### Sam Roe [e5f6a7b8] 2026-12-17T10:00Z\n\nMind the pipes.\n",
    }),
  });
  const result = await pocket(["resolve", "1", "--answer-file", "answer.txt"], {
    cwd: root,
    env: SESSION_ENV,
  });
  assert.deepEqual(result, { stdout: "resolved 01\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/01-dig-beds.md"),
    "# Dig the beds\n\nStatus: resolved\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-18\n\n" +
      "## What to build\n\nTwo beds.\n\n## Answer\n\nDone in abc1234.\n\n" +
      "## Comments\n\n### Sam Roe [e5f6a7b8] 2026-12-17T10:00Z\n\nMind the pipes.\n",
  );
});

void test("an empty answer is refused and writes nothing", async (t) => {
  const root = tree(t, { "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }) });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "1"], { cwd: root, env: SESSION_ENV, stdin: " \n\n" });
  assert.deepEqual(result, {
    stdout: "",
    stderr: 'pocket: resolve 1: empty answer\ntry: echo "<answer>" | pocket resolve 1\n',
    code: 2,
  });
  assert.equal(treeDigest(root), before);
});

void test("resolving another Holder's claim is refused naming them, its age and --take-over", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/02-soil.md": ticket({
      title: "Which soil mix?",
      type: "grilling",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
  });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "2", "--gist", "loam"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Loam.\n",
  });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: resolve 2: claimed by Sam Roe [e5f6a7b8] 3h ago\n" +
      "try: pocket resolve 2 --take-over\n",
    code: 1,
  });
  assert.equal(treeDigest(root), before);
});

void test("resolve --take-over closes a ticket another Holder claimed", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({
      title: "Dig the beds",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
  });
  const result = await pocket(["resolve", "1", "--take-over"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Done.\n",
  });
  assert.deepEqual(result, { stdout: "resolved 01\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/01-dig-beds.md"),
    ticket({
      title: "Dig the beds",
      status: "resolved",
      closed: "2026-12-18",
      body: "## What to build\n\nSomething.\n\n## Answer\n\nDone.\n",
    }),
  );
});

void test("a Decision ticket in an effort with a map needs --gist", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/02-soil.md": ticket({ title: "Which soil mix?", type: "grilling" }),
  });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "2"], { cwd: root, env: SESSION_ENV, stdin: "Loam.\n" });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: resolve 2: 02 is a Decision ticket and the effort has a map: --gist is required\n" +
      'try: pocket resolve 2 --gist "<one-line summary>"\n',
    code: 2,
  });
  assert.equal(treeDigest(root), before);
});

void test("a Decision ticket in an effort without a map resolves with just an answer", async (t) => {
  const root = tree(t, {
    "spec.md": "# Garden\n",
    "issues/02-soil.md": ticket({ title: "Which soil mix?", type: "research" }),
  });
  const result = await pocket(["resolve", "2"], { cwd: root, env: SESSION_ENV, stdin: "Loam.\n" });
  assert.deepEqual(result, { stdout: "resolved 02\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/02-soil.md"),
    ticket({
      title: "Which soil mix?",
      type: "research",
      status: "resolved",
      closed: "2026-12-18",
      body: "## What to build\n\nSomething.\n\n## Answer\n\nLoam.\n",
    }),
  );
});

void test("--gist on an implementation ticket is ignored with a warning; the map is left alone", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/04-dig.md": ticket({ title: "Dig", role: "ready-for-agent" }),
  });
  const result = await pocket(["resolve", "4", "--gist", "dug"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Dug.\n",
  });
  assert.deepEqual(result, {
    stdout: "resolved 04\n",
    stderr: "warning: --gist ignored: it is an implementation ticket\n",
    code: 0,
  });
  assert.equal(read(root, "map.md"), MAP);
});

void test("resolve is refused when the map has no findable ## Decisions so far heading", async (t) => {
  const root = tree(t, {
    "map.md": "# Garden\n\n## Decisions So Far\n\n- old\n",
    "issues/02-soil.md": ticket({ title: "Which soil mix?", type: "grilling" }),
  });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "2", "--gist", "loam"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Loam.\n",
  });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      'pocket: resolve 2: map.md: no "## Decisions so far" heading; the decision line would be dropped\n' +
      'try: add one "## Decisions so far" heading to map.md, then: pocket resolve 2\n',
    code: 1,
  });
  assert.equal(treeDigest(root), before);
});

void test("resolve is refused when ## Decisions so far appears twice", async (t) => {
  const root = tree(t, {
    "map.md": "# Garden\n\n## Decisions so far\n\n## Decisions so far\n",
    "issues/02-soil.md": ticket({ title: "Which soil mix?", type: "grilling" }),
  });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "2", "--gist", "loam"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Loam.\n",
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /map\.md: "## Decisions so far" appears 2 times/);
  assert.equal(treeDigest(root), before);
});

void test("resolving a closed ticket is refused and names reopen", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({ title: "Dig the beds", status: "wontfix" }),
  });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "1"], { cwd: root, env: SESSION_ENV, stdin: "Done.\n" });
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: resolve 1: ticket is wontfix\ntry: pocket reopen 01\n",
    code: 1,
  });
  assert.equal(treeDigest(root), before);
});

void test("an answer with a ## heading is refused: it would split ## Answer", async (t) => {
  const root = tree(t, { "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }) });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "1"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Done.\n\n## Comments\n\nsneaky\n",
  });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /answer has a top-level heading line \(## Comments\)/);
  assert.equal(treeDigest(root), before);
});

void test("a map write is validated: a map with a structured heading twice is refused untouched", async (t) => {
  const root = tree(t, {
    "map.md": "# Garden\n\n## Decisions so far\n\n## Out of scope\n\n- Ponds\n\n## Out of scope\n",
    "issues/02-soil.md": ticket({ title: "Which soil mix?", type: "grilling" }),
  });
  const before = treeDigest(root);
  const result = await pocket(["resolve", "2", "--gist", "loam"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Loam.\n",
  });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      'pocket: resolve 2: refusing to write map.md: "## Out of scope" appears more than once\n' +
      "try: pocket check\n",
    code: 1,
  });
  assert.equal(treeDigest(root), before);
});

void test("after resolve, check finds the ticket and the map clean", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/01-bed-site.md": ticket({
      title: "Where the beds go",
      type: "research",
      status: "resolved",
      body: "## Answer\n\nSouth fence.\n",
    }),
    "issues/02-soil.md": ticket({ title: "Which soil mix?", type: "grilling", claim: MINE }),
  });
  await pocket(["resolve", "2", "--gist", "loam"], {
    cwd: root,
    env: SESSION_ENV,
    stdin: "Loam.\n",
  });
  const check = await pocket(["check"], { cwd: root });
  assert.equal(check.code, 0, check.stdout + check.stderr);
  assert.equal(check.stderr, "");
});
