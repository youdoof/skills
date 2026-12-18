import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const BODY = "## What to build\n\nTurn the soil.\n";

void test("set --role relabels the ticket and leaves title and body alone", async (t) => {
  const root = tree(t, {
    "issues/03-dig-beds.md": ticket({ title: "Dig the beds", role: "needs-triage", body: BODY }),
  });
  const result = await pocket(["set", "3", "--role", "ready-for-agent"], { cwd: root });
  assert.deepEqual(result, {
    stdout: "updated 03 (Role: ready-for-agent)\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    readFileSync(join(root, "issues/03-dig-beds.md"), "utf8"),
    ticket({ title: "Dig the beds", role: "ready-for-agent", body: BODY }),
  );
});

void test("set edits blockers: replace, add and remove, written canonically", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A" }),
    "issues/02-b.md": ticket({ title: "B" }),
    "issues/04-c.md": ticket({ title: "C" }),
    "issues/05-d.md": ticket({ title: "D", type: "task", blockedBy: "01", body: BODY }),
  });
  const file = join(root, "issues/05-d.md");
  const replaced = await pocket(["set", "5", "--blocked-by", "4,2"], { cwd: root });
  assert.equal(replaced.stdout, "updated 05 (Blocked by: 02, 04)\n");
  assert.equal(
    readFileSync(file, "utf8"),
    ticket({ title: "D", type: "task", blockedBy: "02, 04", body: BODY }),
  );
  const edited = await pocket(["set", "5", "--add-blocker", "1", "--remove-blocker", "02,4"], {
    cwd: root,
  });
  assert.equal(edited.stdout, "updated 05 (Blocked by: 01)\n");
  const cleared = await pocket(["set", "5", "--blocked-by", "none"], { cwd: root });
  assert.equal(cleared.stdout, "updated 05 (Blocked by: none)\n");
  assert.equal(readFileSync(file, "utf8"), ticket({ title: "D", type: "task", body: BODY }));
});

void test("set switches Type and Role only when the other is cleared with none", async (t) => {
  const root = tree(t, { "issues/01-a.md": ticket({ title: "A", role: "needs-triage" }) });
  const before = treeDigest(root);
  const refused = await pocket(["set", "1", "--type", "grilling"], { cwd: root });
  assert.deepEqual(refused, {
    stdout: "",
    stderr:
      "pocket: set 1: Type and Role together\ntry: pocket set 01 --role none --type grilling\n",
    code: 1,
  });
  assert.equal(treeDigest(root), before);
  const switched = await pocket(["set", "1", "--role", "none", "--type", "grilling"], {
    cwd: root,
  });
  assert.equal(switched.stdout, "updated 01 (Type: grilling, Role: none)\n");
  assert.equal(
    readFileSync(join(root, "issues/01-a.md"), "utf8"),
    ticket({ title: "A", type: "grilling" }),
  );
});

void test("set refusals leave the tree byte-identical", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A" }),
    "issues/02-done.md": ticket({ title: "Done", status: "resolved" }),
    "issues/03-odd.md": "# Odd\nStatus: maybe\nBlocked by: none\n",
    "map.md": "# Map\n",
  });
  const before = treeDigest(root);
  const cases: [string[], string, number][] = [
    [["set", "1", "--add-blocker", "7"], "pocket: set 1: unknown blocker 07", 1],
    [["set", "1", "--blocked-by", "2,8,9"], "pocket: set 1: unknown blockers 08, 09", 1],
    [["set", "1", "--add-blocker", "1"], "pocket: set 1: ticket 01 cannot block itself", 1],
    [["set", "2", "--role", "ready-for-agent"], "pocket: set 2: Role on a resolved ticket", 1],
    [
      ["set", "3", "--role", "needs-info"],
      "pocket: set 3: issues/03-odd.md is unparseable: Status: unknown maybe",
      1,
    ],
    [["set", "9", "--role", "needs-info"], "pocket: set 9: no such ticket in this effort", 1],
    [
      ["set", "1", "--type", "task", "--role", "needs-info"],
      "pocket: set 1: Type and Role together",
      2,
    ],
    [["set", "1"], "pocket: set 1: nothing to set", 2],
    [
      ["set", "1", "--role", "soon"],
      "pocket: set 1: unknown Role soon (needs-triage, needs-info, ready-for-agent, ready-for-human)",
      2,
    ],
    [
      ["set", "1", "--add-blocker", "none"],
      "pocket: set 1: --add-blocker: expected ticket numbers like 1,4",
      2,
    ],
    [
      ["set", "1", "--blocked-by", "2", "--add-blocker", "2"],
      "pocket: set 1: --blocked-by replaces the list; don't combine it",
      2,
    ],
    [
      ["set", "1", "--add-blocker", "2", "--remove-blocker", "2"],
      "pocket: set 1: both added and removed: 02",
      2,
    ],
  ];
  for (const [argv, line, code] of cases) {
    const result = await pocket(argv, { cwd: root });
    assert.equal(result.stderr.split("\n")[0], line, argv.join(" "));
    assert.equal(result.code, code, argv.join(" "));
    assert.equal(result.stdout, "");
  }
  assert.equal(treeDigest(root), before);
});

void test("set may change the Type of a closed ticket and its blockers", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A" }),
    "issues/02-done.md": ticket({ title: "Done", status: "resolved", type: "task" }),
  });
  const result = await pocket(["set", "2", "--type", "research", "--add-blocker", "1"], {
    cwd: root,
  });
  assert.equal(result.stdout, "updated 02 (Type: research, Blocked by: 01)\n");
});

void test("set warns about no-op blocker edits and writes nothing when nothing changes", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": ticket({ title: "A" }),
    "issues/02-b.md": ticket({ title: "B", role: "ready-for-agent", blockedBy: "01" }),
  });
  const before = treeDigest(root);
  const result = await pocket(
    ["set", "2", "--add-blocker", "1", "--remove-blocker", "3", "--json"],
    { cwd: root },
  );
  assert.equal(
    result.stderr,
    "warning: 02 is already blocked by 01\nwarning: 03 does not block 02\n",
  );
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "set",
    ok: true,
    warnings: ["02 is already blocked by 01", "03 does not block 02"],
    ticket: 2,
    updated: [],
    changed: [],
  });
  const same = await pocket(["set", "2", "--role", "ready-for-agent"], { cwd: root });
  assert.equal(same.stdout, "unchanged 02\n");
  assert.equal(treeDigest(root), before);
});

void test("set --json lists the updated header lines and the changed file", async (t) => {
  const root = tree(t, { "issues/07-sow.md": ticket({ title: "Sow seeds" }) });
  const result = await pocket(["set", "issues/07-sow.md", "--role", "needs-info", "--json"], {
    cwd: root,
  });
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "set",
    ok: true,
    warnings: [],
    ticket: 7,
    updated: ["Role: needs-info"],
    changed: [{ file: "issues/07-sow.md", action: "updated" }],
  });
});
