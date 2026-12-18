import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

void test("show prints one derived status line, then the file exactly as it is on disk", async (t) => {
  const file = ticket({
    title: "Dig the beds",
    role: "ready-for-agent",
    body: "Use a spade.  \n\n\n",
  });
  const root = tree(t, { "issues/07-dig-beds.md": file });
  const result = await pocket(["show", "7"], { cwd: root });
  assert.deepEqual(result, { stdout: `07  frontier\n${file}`, stderr: "", code: 0 });
});

void test("the status line derives state, claim holder and age, and open blockers", async (t) => {
  const root = tree(t, {
    "issues/01-done.md": ticket({ title: "Done", status: "resolved" }),
    "issues/02-held.md": ticket({ title: "Held", claim: "Pat Doe [a1b2c3d4] 2026-12-16T09:00Z" }),
    "issues/03-waits.md": ticket({ title: "Waits", blockedBy: "01, 02, 04, 99" }),
    "issues/04-broken.md": "# Broken\nOwner: x\n",
    "issues/05-raw.md": ticket({ title: "Raw", role: "needs-triage" }),
    "issues/06-replaced.md": ticket({ title: "Old", status: "superseded", supersededBy: "07" }),
    "issues/07-held-and-waiting.md": ticket({
      title: "Both",
      blockedBy: "05",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T11:15Z",
    }),
    "issues/08-gone.md": ticket({ title: "Gone", status: "moved", movedTo: "../other" }),
  });
  const statusLine = async (n: string): Promise<string> =>
    (await pocket(["show", n], { cwd: root })).stdout.split("\n")[0] ?? "";
  assert.equal(await statusLine("1"), "01  resolved");
  assert.equal(await statusLine("2"), "02  claimed by Pat Doe [a1b2c3d4] 2d ago");
  assert.equal(await statusLine("3"), "03  blocked  waits on 02, 04, 99");
  assert.equal(await statusLine("5"), "05  triage needs-triage");
  assert.equal(await statusLine("6"), "06  superseded by 07");
  assert.equal(await statusLine("7"), "07  claimed by Sam Roe [e5f6a7b8] 45m ago  waits on 05");
  assert.equal(await statusLine("8"), "08  moved to ../other");
});

void test("an unparseable ticket shows as unparseable and still prints its file", async (t) => {
  const file = "# Broken\nOwner: x\n\nBody kept.\n";
  const root = tree(t, { "issues/04-broken.md": file });
  const result = await pocket(["show", "4"], { cwd: root });
  assert.deepEqual(result, {
    stdout: `04  unparseable: line 2: unknown key Owner\n${file}`,
    stderr: "",
    code: 0,
  });
});

void test("a ticket is addressed as 10, 010 or a path to its file", async (t) => {
  const file = ticket({ title: "Ten" });
  const root = tree(t, {
    "garden/map.md": "# Garden\n",
    "garden/issues/10-ten.md": file,
    "garden/issues/100-hundred.md": ticket({ title: "Hundred" }),
    "elsewhere/readme.txt": "",
  });
  const expected = { stdout: `10  frontier\n${file}`, stderr: "", code: 0 };
  const garden = join(root, "garden");
  assert.deepEqual(await pocket(["show", "10"], { cwd: garden }), expected);
  assert.deepEqual(await pocket(["show", "010"], { cwd: garden }), expected);
  assert.deepEqual(await pocket(["show", "issues/10-ten.md"], { cwd: garden }), expected);
  assert.deepEqual(
    await pocket(["show", "../garden/issues/10-ten.md"], { cwd: join(root, "elsewhere") }),
    expected,
    "a path finds its own effort, wherever the cwd is",
  );
});

void test("a missing ticket is an error with a try: line", async (t) => {
  const root = tree(t, { "issues/01-one.md": ticket({ title: "One" }) });
  assert.deepEqual(await pocket(["show", "42"], { cwd: root }), {
    stdout: "",
    stderr: "pocket: show 42: no such ticket in this effort\ntry: pocket list\n",
    code: 1,
  });
  assert.deepEqual(await pocket(["show", "issues/42-nope.md"], { cwd: root }), {
    stdout: "",
    stderr: "pocket: show issues/42-nope.md: no such ticket file\ntry: pocket list\n",
    code: 1,
  });
  assert.deepEqual(await pocket(["show", "notes.txt"], { cwd: root }), {
    stdout: "",
    stderr:
      "pocket: show notes.txt: not a ticket: expected <N> or issues/<N>-<slug>.md\ntry: pocket list\n",
    code: 1,
  });
});

void test("two files with one number make the number ambiguous; each path still shows", async (t) => {
  const root = tree(t, {
    "issues/03-a.md": ticket({ title: "A" }),
    "issues/03-b.md": ticket({ title: "B" }),
  });
  assert.deepEqual(await pocket(["show", "3"], { cwd: root }), {
    stdout: "",
    stderr:
      "pocket: show 3: ambiguous: issues/03-a.md, issues/03-b.md\ntry: pocket show issues/03-a.md\n",
    code: 1,
  });
  const byPath = await pocket(["show", "issues/03-b.md"], { cwd: root });
  assert.equal(byPath.stdout.split("\n")[0], "03  unparseable: duplicate ticket number");
});

void test("show --json carries the derived fields and the raw text", async (t) => {
  const held = ticket({
    title: "Held",
    blockedBy: "01",
    claim: "Pat Doe [a1b2c3d4] 2026-12-16T09:00Z",
  });
  const broken = "# Broken\nOwner: x\n";
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base" }),
    "issues/02-held.md": held,
    "issues/03-broken.md": broken,
  });
  const json = async (n: string): Promise<unknown> =>
    JSON.parse((await pocket(["show", n, "--json"], { cwd: root })).stdout);
  assert.deepEqual(await json("2"), {
    pocket: 1,
    command: "show",
    ok: true,
    warnings: [],
    ticket: 2,
    file: "issues/02-held.md",
    title: "Held",
    state: "claimed",
    claim: { human: "Pat Doe", session: "a1b2c3d4", time: "2026-12-16T09:00Z", age: "2d" },
    openBlockers: [1],
    reason: null,
    status: "02  claimed by Pat Doe [a1b2c3d4] 2d ago  waits on 01",
    text: held,
  });
  assert.deepEqual(await json("3"), {
    pocket: 1,
    command: "show",
    ok: true,
    warnings: [],
    ticket: 3,
    file: "issues/03-broken.md",
    title: null,
    state: "unparseable",
    claim: null,
    openBlockers: [],
    reason: "line 2: unknown key Owner",
    status: "03  unparseable: line 2: unknown key Owner",
    text: broken,
  });
});

void test("a closed ticket is held by nothing: list, show and show --json report no open blockers", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base" }),
    "issues/02-dropped.md": ticket({ title: "Dropped", status: "wontfix", blockedBy: "01" }),
  });
  const list = await pocket(["list"], { cwd: root });
  assert.match(list.stdout, /^02 +wontfix +- +01 +Dropped$/m);
  const listed = JSON.parse((await pocket(["list", "--json"], { cwd: root })).stdout) as {
    tickets: { ticket: number; openBlockers: number[] }[];
  };
  assert.deepEqual(listed.tickets.find((x) => x.ticket === 2)?.openBlockers, []);
  assert.equal((await pocket(["show", "2"], { cwd: root })).stdout.split("\n")[0], "02  wontfix");
  const shown = JSON.parse((await pocket(["show", "2", "--json"], { cwd: root })).stdout) as {
    openBlockers: number[];
  };
  assert.deepEqual(shown.openBlockers, []);
});
