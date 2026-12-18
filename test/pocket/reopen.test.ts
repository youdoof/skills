import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const AS = ["--as", "bot-7"];
const read = (root: string, file: string): string => readFileSync(join(root, file), "utf8");

const MAP =
  "# Garden\n\n## Destination\n\nA vegetable garden.\n\n" +
  "## Decisions so far\n\n- [Soil type?](issues/01-soil.md): loam\n\n" +
  "## Out of scope\n\n- Fruit trees\n\n## Notes\n\nNone yet.\n";

void test("resolve then reopen restores map.md byte-identical and keeps the answer as history", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/01-soil.md": ticket({ title: "Soil type?", type: "research", status: "resolved" }),
    "issues/02-beds.md": ticket({
      title: "Raised beds or rows?",
      type: "grilling",
      body: "## Question\n\nBeds or rows?\n",
    }),
  });
  const resolved = await pocket(["resolve", "2", "--gist", "raised beds", ...AS], {
    cwd: root,
    stdin: "Raised beds drain better.\n",
    now: new Date("2026-12-15T10:00:00Z"),
  });
  assert.equal(resolved.code, 0, resolved.stderr);
  assert.notEqual(read(root, "map.md"), MAP);

  const result = await pocket(["reopen", "2"], { cwd: root });
  assert.deepEqual(result, { stdout: "reopened 02; map: -1 decision\n", stderr: "", code: 0 });
  assert.equal(read(root, "map.md"), MAP);
  assert.equal(
    read(root, "issues/02-beds.md"),
    "# Raised beds or rows?\n\nType: grilling\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\n" +
      "## Question\n\nBeds or rows?\n\n## Previous answer (2026-12-15)\n\nRaised beds drain better.\n",
  );
});

void test("close out-of-scope then reopen restores map.md byte-identical and reports the removed line", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/03-pond.md": ticket({ title: "Where does the pond go?", type: "research" }),
  });
  const closed = await pocket(["close", "3", "out-of-scope", "-m", "No ponds here.", ...AS], {
    cwd: root,
  });
  assert.equal(closed.code, 0, closed.stderr);
  const result = await pocket(["reopen", "3", "--json"], { cwd: root });
  assert.equal(result.code, 0, result.stderr);
  const envelope = JSON.parse(result.stdout) as Record<string, unknown>;
  assert.equal(envelope["was"], "out-of-scope");
  assert.equal(
    envelope["mapLine"],
    "- [Where does the pond go?](issues/03-pond.md): No ponds here.",
  );
  assert.deepEqual(envelope["changed"], [
    { file: "issues/03-pond.md", action: "reopened" },
    { file: "map.md", action: "out-of-scope-removed" },
  ]);
  assert.equal(read(root, "map.md"), MAP);
  assert.equal(
    read(root, "issues/03-pond.md"),
    "# Where does the pond go?\n\nType: research\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\n" +
      "## What to build\n\nSomething.\n\n## Previous answer (2026-12-18)\n\nNo ponds here.\n",
  );
});

void test("a hand-edited map line makes reopen warn and leave map.md alone", async (t) => {
  const map =
    "# Garden\n\n## Out of scope\n\n- [Pond](issues/03-pond.md): No ponds, ever (agreed with Sam).\n";
  const root = tree(t, {
    "map.md": map,
    "issues/03-pond.md": ticket({
      title: "Pond",
      type: "research",
      status: "out-of-scope",
      body: "## Answer\n\nNo ponds.\n",
    }),
  });
  const result = await pocket(["reopen", "3"], { cwd: root });
  assert.equal(result.code, 0);
  assert.equal(result.stdout, "reopened 03\n");
  assert.match(result.stderr, /map\.md.*hand-edited.*map left alone/);
  assert.equal(read(root, "map.md"), map);
  assert.equal(
    read(root, "issues/03-pond.md"),
    "# Pond\n\nType: research\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\n" +
      "## Previous answer (2026-12-10)\n\nNo ponds.\n",
  );
});

void test("reopening an open ticket is refused and leaves the tree untouched", async (t) => {
  const root = tree(t, { "issues/01-soil.md": ticket({ title: "Soil" }) });
  const before = treeDigest(root);
  const result = await pocket(["reopen", "1"], { cwd: root });
  assert.equal(result.code, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /ticket is open/);
  assert.equal(treeDigest(root), before);
});

void test("reopen clears Superseded by and Closed and keeps the rest of the body", async (t) => {
  const root = tree(t, {
    "issues/05-hose.md": ticket({
      title: "Buy a hose",
      status: "superseded",
      supersededBy: "12",
      blockedBy: "02",
      body: "## What to build\n\nA hose.\n\n## Answer\n\nSuperseded by 12.\n\n## Comments\n\n### Pat [x] 2026-12-11T09:00Z\n\nOk.\n",
    }),
    "issues/02-tap.md": ticket({ title: "Fit a tap", status: "resolved" }),
    "issues/12-drip.md": ticket({ title: "Lay drip irrigation" }),
  });
  const result = await pocket(["reopen", "5"], { cwd: root });
  assert.deepEqual(result, { stdout: "reopened 05\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/05-hose.md"),
    "# Buy a hose\n\nStatus: open\nBlocked by: 02\nCreated: 2026-12-01\n\n" +
      "## What to build\n\nA hose.\n\n## Previous answer (2026-12-10)\n\nSuperseded by 12.\n\n" +
      "## Comments\n\n### Pat [x] 2026-12-11T09:00Z\n\nOk.\n",
  );
});
