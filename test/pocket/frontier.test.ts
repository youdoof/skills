import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

void test("frontier lists an open, unblocked, unclaimed ticket from the effort holding the cwd", async (t) => {
  const root = tree(t, {
    "garden/map.md": "# Garden\n",
    "garden/issues/01-dig-beds.md": ticket({ title: "Dig the beds", role: "ready-for-agent" }),
  });
  const result = await pocket(["frontier"], { cwd: join(root, "garden") });
  assert.deepEqual(result, { stdout: "01  ready-for-agent  Dig the beds\n", stderr: "", code: 0 });
});

void test("the effort is the nearest directory above the cwd holding issues/, map.md or spec.md", async (t) => {
  const root = tree(t, {
    "outer/map.md": "# Outer\n",
    "outer/issues/01-outer.md": ticket({ title: "Outer ticket" }),
    "outer/inner/spec.md": "# Spec\n",
    "outer/inner/notes/deep/keep.txt": "",
    "outer/other/issues/01-other.md": ticket({ title: "Other ticket" }),
  });
  const fromDeep = await pocket(["frontier"], { cwd: join(root, "outer/inner/notes/deep") });
  assert.equal(
    fromDeep.stdout,
    "nothing takeable: no open tickets\n",
    "spec.md alone marks inner/",
  );
  const fromOther = await pocket(["frontier"], { cwd: join(root, "outer/other/issues") });
  assert.equal(fromOther.stdout, "01  -  Other ticket\n");
  const fromIssues = await pocket(["frontier"], { cwd: join(root, "outer/issues") });
  assert.equal(fromIssues.stdout, "01  -  Outer ticket\n");
});

void test("an effort with only an issues/ folder is an effort", async (t) => {
  const root = tree(t, { "issues/01-solo.md": ticket({ title: "Solo", type: "task" }) });
  assert.equal((await pocket(["frontier"], { cwd: root })).stdout, "01  task  Solo\n");
});

void test("outside any effort, frontier is refused and names -e", async (t) => {
  const root = tree(t, { "loose/readme.txt": "" });
  const result = await pocket(["frontier"], { cwd: join(root, "loose") });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: frontier: no effort holds the current directory, and no tracker root was found\n" +
      "try: pocket -e <path> frontier\n",
    code: 1,
  });
});

void test("frontier keeps open, unclaimed tickets with a takeable Role or a Type, in numeric order", async (t) => {
  const root = tree(t, {
    "issues/100-hundred.md": ticket({ title: "Past ninety-nine", role: "ready-for-human" }),
    "issues/9-nine.md": ticket({ title: "Nine, unpadded", type: "grilling" }),
    "issues/10-ten.md": ticket({ title: "Ten, no kind" }),
    "issues/11-claimed.md": ticket({
      title: "Held",
      claim: "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z",
    }),
    "issues/12-triage.md": ticket({ title: "Raw", role: "needs-triage" }),
    "issues/13-info.md": ticket({ title: "Unclear", role: "needs-info" }),
    "issues/14-done.md": ticket({ title: "Done", status: "resolved" }),
    "issues/15-dropped.md": ticket({ title: "Dropped", status: "wontfix" }),
    "issues/notes.txt": "not a ticket",
  });
  const result = await pocket(["frontier"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "09   grilling         Nine, unpadded\n" +
      "10   -                Ten, no kind\n" +
      "100  ready-for-human  Past ninety-nine\n",
    stderr: "",
    code: 0,
  });
});

void test("a blocker clears once closed for any reason; reasons other than resolved are flagged", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base", status: "resolved" }),
    "issues/02-skipped.md": ticket({ title: "Skipped", status: "wontfix" }),
    "issues/03-replaced.md": ticket({
      title: "Replaced",
      status: "superseded",
      supersededBy: "06",
    }),
    "issues/04-elsewhere.md": ticket({ title: "Elsewhere", status: "moved", movedTo: "../other" }),
    "issues/05-uses-all.md": ticket({ title: "Uses all four", blockedBy: "01, 02, 03, 04" }),
    "issues/06-replacement.md": ticket({ title: "Replacement", blockedBy: "07" }),
    "issues/07-open.md": ticket({ title: "Still open", role: "needs-triage" }),
    "issues/08-waits.md": ticket({ title: "Waits on open", blockedBy: "01, 07" }),
  });
  const result = await pocket(["frontier"], { cwd: root });
  assert.equal(
    result.stdout,
    "05  -  !02 wontfix  !03 superseded  !04 moved  Uses all four\n",
    "a superseded blocker is not followed to its open replacement",
  );
});

void test("unknown blockers and unparseable tickets count as blocking and unparseable files are warned about", async (t) => {
  const root = tree(t, {
    "issues/01-broken.md": "# Broken\nStatus: open\nBlocked by: none\nOwner: someone\n",
    "issues/02-on-broken.md": ticket({ title: "On broken", blockedBy: "01" }),
    "issues/03-on-ghost.md": ticket({ title: "On ghost", blockedBy: "42" }),
    "issues/04-free.md": ticket({ title: "Free" }),
  });
  const result = await pocket(["frontier"], { cwd: root });
  assert.deepEqual(result, {
    stdout: "04  -  Free\n",
    stderr: "warning: issues/01-broken.md: unparseable: line 4: unknown key Owner\n",
    code: 0,
  });
});

void test("the strict reader leaves anything outside the canonical grammar unparseable", async (t) => {
  const cases: [string, string, string][] = [
    ["lowercase key", "# T\nstatus: open\nBlocked by: none\n", "line 2: unknown key status"],
    ["key order", "# T\nBlocked by: none\nStatus: open\n", "line 3: Status out of order"],
    [
      "duplicate key",
      "# T\nStatus: open\nStatus: open\nBlocked by: none\n",
      "line 3: duplicate key Status",
    ],
    ["no colon", "# T\nStatus open\nBlocked by: none\n", 'line 2: expected "Key: value"'],
    ["missing title", "Status: open\nBlocked by: none\n", 'line 1: expected "# <title>"'],
    ["missing Status", "# T\nBlocked by: none\n", "missing Status"],
    ["missing Blocked by", "# T\nStatus: open\n", "missing Blocked by"],
    ["legacy status", "# T\nStatus: claimed\nBlocked by: none\n", "Status: unknown claimed"],
    [
      "legacy none",
      "# T\nStatus: open\nBlocked by: None\n",
      "Blocked by: not a ticket number: None",
    ],
    [
      "prose blockers",
      "# T\nStatus: open\nBlocked by: 01 (the base)\n",
      "Blocked by: not a ticket number: 01 (the base)",
    ],
    ["unknown Type", "# T\nType: chore\nStatus: open\nBlocked by: none\n", "Type: unknown chore"],
    ["unknown Role", "# T\nRole: ready\nStatus: open\nBlocked by: none\n", "Role: unknown ready"],
    [
      "Type with Role",
      "# T\nType: task\nRole: ready-for-agent\nStatus: open\nBlocked by: none\n",
      "Type and Role together",
    ],
    [
      "bad claim",
      "# T\nStatus: open\nBlocked by: none\nClaim: Pat\n",
      'Claim: expected "<human> [<session>] <YYYY-MM-DDTHH:MMZ>"',
    ],
    [
      "bad date",
      "# T\nStatus: open\nBlocked by: none\nCreated: 18/12/2026\n",
      "Created: bad date 18/12/2026",
    ],
    [
      "bold dialect",
      "# T\n\n**Status:** open\n**Blocked by:** none\n",
      'line 3: expected "Key: value"',
    ],
  ];
  for (const [name, text, reason] of cases) {
    const root = tree(t, {
      "issues/01-case.md": text,
      "issues/02-after.md": ticket({ title: "After", blockedBy: "01" }),
    });
    const result = await pocket(["frontier"], { cwd: root });
    assert.deepEqual(
      result,
      {
        stdout: "nothing takeable: 01 unparseable; 02 waits on 01 (unparseable)\n",
        stderr: `warning: issues/01-case.md: unparseable: ${reason}\n`,
        code: 0,
      },
      name,
    );
  }
});

void test("a header may run to the end of the file and blockers in any order are read as numbers", async (t) => {
  const root = tree(t, {
    "issues/01-a.md": "# A\nStatus: resolved\nBlocked by: none\nClosed: 2026-12-02",
    "issues/2-b.md": "# B\nStatus: wontfix\nBlocked by: none\nClosed: 2026-12-02\n",
    "issues/03-c.md": "# C.\nRole: ready-for-agent\nStatus: open\nBlocked by: 2, 01, 02\n",
  });
  assert.equal(
    (await pocket(["frontier"], { cwd: root })).stdout,
    "03  ready-for-agent  !02 wontfix  C.\n",
  );
});

void test("two files with the same number are both unparseable", async (t) => {
  const root = tree(t, {
    "issues/01-first.md": ticket({ title: "First" }),
    "issues/1-second.md": ticket({ title: "Second" }),
  });
  assert.deepEqual(await pocket(["frontier"], { cwd: root }), {
    stdout: "nothing takeable: 01 unparseable; 01 unparseable\n",
    stderr:
      "warning: issues/01-first.md: unparseable: duplicate ticket number\n" +
      "warning: issues/1-second.md: unparseable: duplicate ticket number\n",
    code: 0,
  });
});

void test("an empty frontier exits 0 and explains which ticket waits on which, who holds claims and what needs triage", async (t) => {
  const root = tree(t, {
    "issues/10-base.md": ticket({ title: "Base", claim: "Pat Doe [a1b2c3d4] 2026-12-16T11:00Z" }),
    "issues/11-next.md": ticket({ title: "Next", blockedBy: "10" }),
    "issues/12-raw.md": ticket({ title: "Raw", role: "needs-triage" }),
    "issues/13-both.md": ticket({ title: "Both", blockedBy: "99, 12, 11" }),
    "issues/14-recent.md": ticket({ title: "Recent", claim: "- [s1] 2026-12-18T11:15Z" }),
    "issues/15-hours.md": ticket({ title: "Hours", claim: "Lee [s2] 2026-12-18T07:30Z" }),
    "issues/16-closed.md": ticket({ title: "Closed", status: "resolved" }),
  });
  const result = await pocket(["frontier"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "nothing takeable: 10 claimed by Pat Doe [a1b2c3d4] 2d ago; 11 waits on 10 (claimed by Pat Doe [a1b2c3d4] 2d ago); " +
      "12 needs-triage; 13 waits on 11, 12, 99 (unknown); 14 claimed by - [s1] 45m ago; 15 claimed by Lee [s2] 4h ago\n",
    stderr: "",
    code: 0,
  });
});

void test("an effort with no open tickets says so", async (t) => {
  const empty = tree(t, { "map.md": "# Map\n" });
  assert.deepEqual(await pocket(["frontier"], { cwd: empty }), {
    stdout: "nothing takeable: no open tickets\n",
    stderr: "",
    code: 0,
  });
  const done = tree(t, { "issues/01-done.md": ticket({ title: "Done", status: "resolved" }) });
  assert.equal(
    (await pocket(["frontier"], { cwd: done })).stdout,
    "nothing takeable: no open tickets\n",
  );
});

void test("frontier --json gives each entry's number, file, title, kind and flags", async (t) => {
  const root = tree(t, {
    "issues/01-gone.md": ticket({ title: "Gone", status: "out-of-scope" }),
    "issues/02-next.md": ticket({ title: "Next", type: "research", blockedBy: "01" }),
    "issues/03-plain.md": ticket({ title: "Plain" }),
  });
  const result = await pocket(["frontier", "--json"], { cwd: root });
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "frontier",
    ok: true,
    warnings: [],
    frontier: [
      {
        ticket: 2,
        file: "issues/02-next.md",
        title: "Next",
        kind: "research",
        flags: [{ ticket: 1, status: "out-of-scope" }],
      },
      { ticket: 3, file: "issues/03-plain.md", title: "Plain", kind: null, flags: [] },
    ],
    explanation: [],
  });
});

void test("an empty frontier's --json carries the explanation, one object per ticket", async (t) => {
  const root = tree(t, {
    "issues/01-held.md": ticket({ title: "Held", claim: "Pat [abc] 2026-12-18T10:00Z" }),
    "issues/02-next.md": ticket({ title: "Next", blockedBy: "01" }),
    "issues/03-raw.md": ticket({ title: "Raw", role: "needs-info" }),
    "issues/04-bad.md": "# Bad\n",
  });
  const result = await pocket(["frontier", "--json"], { cwd: root });
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "frontier",
    ok: true,
    warnings: ["issues/04-bad.md: unparseable: missing Status"],
    frontier: [],
    explanation: [
      { ticket: 1, state: "claimed", waitsOn: [], text: "01 claimed by Pat [abc] 2h ago" },
      {
        ticket: 2,
        state: "blocked",
        waitsOn: [1],
        text: "02 waits on 01 (claimed by Pat [abc] 2h ago)",
      },
      { ticket: 3, state: "triage", waitsOn: [], text: "03 needs-info" },
      { ticket: 4, state: "unparseable", waitsOn: [], text: "04 unparseable" },
    ],
  });
});

void test("-e names the effort by a cwd-relative path", async (t) => {
  const root = tree(t, {
    "work/garden/issues/01-dig.md": ticket({ title: "Dig" }),
    "work/elsewhere/keep.txt": "",
  });
  const cwd = join(root, "work/elsewhere");
  assert.equal((await pocket(["-e", "../garden", "frontier"], { cwd })).stdout, "01  -  Dig\n");
  assert.deepEqual(await pocket(["frontier", "-e", "."], { cwd }), {
    stdout: "",
    stderr:
      "pocket: frontier: not an effort: ., and no tracker root was found\n" +
      "try: pocket -e <path> frontier\n",
    code: 1,
  });
});

void test("frontier --mine lists only your own claims, with their age, in number order", async (t) => {
  const root = tree(t, {
    "issues/03-mine-old.md": ticket({
      title: "Old work",
      type: "task",
      blockedBy: "05",
      claim: "Pat Doe [a1b2c3d4] 2026-12-16T09:00Z",
    }),
    "issues/05-theirs.md": ticket({
      title: "Theirs",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
    "issues/10-mine.md": ticket({
      title: "New work",
      role: "ready-for-agent",
      claim: "Other Name [a1b2c3d4] 2026-12-18T11:15Z",
    }),
    "issues/11-free.md": ticket({ title: "Free" }),
  });
  const result = await pocket(["frontier", "--mine"], {
    cwd: root,
    env: { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-0000" },
  });
  assert.deepEqual(result, {
    stdout:
      "03  task             claimed 2d ago   Old work\n" +
      "10  ready-for-agent  claimed 45m ago  New work\n",
    stderr: "",
    code: 0,
  });
});

void test("frontier --mine with no claims says so and exits 0", async (t) => {
  const root = tree(t, { "issues/01-free.md": ticket({ title: "Free" }) });
  const result = await pocket(["frontier", "--mine", "--as", "bot-7"], { cwd: root });
  assert.deepEqual(result, { stdout: "no claims held by [bot-7]\n", stderr: "", code: 0 });
});

void test("frontier --mine needs a session or --as", async (t) => {
  const root = tree(t, { "issues/01-free.md": ticket({ title: "Free" }) });
  const result = await pocket(["frontier", "--mine"], { cwd: root });
  assert.equal(result.code, 2);
  assert.equal(result.stderr.split("\n")[1], "try: pocket frontier --mine --as <name>");
});

void test("frontier --mine --json gives each claim with its age", async (t) => {
  const root = tree(t, {
    "issues/02-mine.md": ticket({ title: "Mine", claim: "- [bot-7] 2026-12-18T10:00Z" }),
  });
  const result = await pocket(["frontier", "--mine", "--json", "--as", "bot-7"], { cwd: root });
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "frontier",
    ok: true,
    warnings: [],
    frontier: [
      {
        ticket: 2,
        file: "issues/02-mine.md",
        title: "Mine",
        kind: null,
        flags: [],
        claim: { human: "-", session: "bot-7", time: "2026-12-18T10:00Z", age: "2h" },
      },
    ],
    explanation: [],
  });
});

void test("frontier --mine still warns about unparseable tickets, which might be yours", async (t) => {
  const root = tree(t, { "issues/01-odd.md": "# Odd\nStatus: maybe\nBlocked by: none\n" });
  const result = await pocket(["frontier", "--mine", "--as", "bot-7"], { cwd: root });
  assert.equal(result.stderr, "warning: issues/01-odd.md: unparseable: Status: unknown maybe\n");
});
