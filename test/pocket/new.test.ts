import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

void test("new writes a canonical open ticket with today's Created and the body from stdin", async (t) => {
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }),
    "issues/02-sow.md": ticket({ title: "Sow seeds" }),
  });
  const result = await pocket(["new", "Water the beds", "--role", "ready-for-agent"], {
    cwd: root,
    stdin: "## What to build\n\nWater them.\n",
    now: new Date("2026-12-18T23:30:00Z"),
  });
  assert.deepEqual(result, {
    stdout: "created 03 issues/03-water-the-beds.md\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    readFileSync(join(root, "issues/03-water-the-beds.md"), "utf8"),
    ticket({
      title: "Water the beds",
      role: "ready-for-agent",
      created: "2026-12-18",
      body: "## What to build\n\nWater them.\n",
    }),
  );
});

void test("new --blocked-by writes the blockers ascending, deduplicated and padded", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A" }),
    "issues/04-b.md": ticket({ title: "B" }),
  });
  const result = await pocket(["new", "C", "--type", "task", "--blocked-by", "4, 1,04"], {
    cwd: root,
    stdin: "Body.\n",
  });
  assert.equal(result.stdout, "created 05 issues/05-c.md\n");
  assert.equal(
    readFileSync(join(root, "issues/05-c.md"), "utf8"),
    ticket({
      title: "C",
      type: "task",
      blockedBy: "01, 04",
      created: "2026-12-18",
      body: "Body.\n",
    }),
  );
});

void test("new numbers past 99 with three digits and slugs keep dots", async (t) => {
  const root = tree(t, { "issues/99-last.md": ticket({ title: "Last" }) });
  const result = await pocket(["new", "Ship v0.4.0, at last!"], { cwd: root, stdin: "x\n" });
  assert.equal(result.stdout, "created 100 issues/100-ship-v0.4.0-at-last.md\n");
});

void test("new refuses refusals without touching the tree", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A" }),
    "map.md": "# Map\n",
  });
  const before = treeDigest(root);
  const cases: [string[], string, number][] = [
    [["new", "B", "--blocked-by", "1,7,9"], "pocket: new: unknown blockers 07, 09", 1],
    [["new", "B", "--blocked-by", "2"], "pocket: new: ticket 02 cannot block itself", 1],
    [
      ["new", "B", "--type", "task", "--role", "needs-info"],
      "pocket: new: Type and Role together",
      2,
    ],
    [
      ["new", "B", "--role", "urgent"],
      "pocket: new: unknown Role urgent (needs-triage, needs-info, ready-for-agent, ready-for-human)",
      2,
    ],
    [
      ["new", "B", "--type", "epic"],
      "pocket: new: unknown Type epic (research, prototype, grilling, task)",
      2,
    ],
    [
      ["new", "B", "--blocked-by", "one"],
      "pocket: new: --blocked-by: expected ticket numbers like 1,4",
      2,
    ],
    [["new", "  "], "pocket: new: the title must be one non-empty line", 2],
    [["new", "!!!"], "pocket: new: the title needs a letter or digit for the filename", 2],
    [["new"], "pocket: new: wrong number of arguments", 2],
  ];
  for (const [argv, line, code] of cases) {
    const result = await pocket(argv, { cwd: root, stdin: "Body.\n" });
    assert.equal(result.stderr.split("\n")[0], line, argv.join(" "));
    assert.equal(result.code, code, argv.join(" "));
    assert.equal(result.stdout, "");
  }
  assert.equal(treeDigest(root), before);
});

void test("new in an effort without issues/ creates it and starts at 01", async (t) => {
  const root = tree(t, { "map.md": "# Map\n" });
  const result = await pocket(["new", "First"], { cwd: root, stdin: "Body.\n" });
  assert.equal(result.stdout, "created 01 issues/01-first.md\n");
  assert.equal(
    readFileSync(join(root, "issues/01-first.md"), "utf8"),
    ticket({ title: "First", created: "2026-12-18", body: "Body.\n" }),
  );
});

void test("new --json reports the number, the file and the changed list", async (t) => {
  const root = tree(t, { "issues/01-a.md": ticket({ title: "A" }) });
  const result = await pocket(["new", "B", "--json", "-e", root], { cwd: "/", stdin: "x\n" });
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "new",
    ok: true,
    warnings: [],
    ticket: 2,
    file: "issues/02-b.md",
    changed: [{ file: "issues/02-b.md", action: "created" }],
  });
});
