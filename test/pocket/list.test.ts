import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

void test("list shows every ticket in number order with a derived STATE and a footer of counts", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Lay the base", type: "task", status: "resolved" }),
    "issues/02-walls.md": ticket({ title: "Raise the walls", role: "ready-for-agent" }),
    "issues/03-roof.md": ticket({
      title: "Roof it",
      blockedBy: "01, 02",
      role: "ready-for-agent",
    }),
    "issues/10-paint.md": ticket({
      title: "Paint",
      claim: "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z",
    }),
    "issues/11-garden.md": ticket({ title: "Garden?", role: "needs-info" }),
    "issues/12-pool.md": ticket({ title: "Pool", status: "wontfix" }),
  });
  const result = await pocket(["list"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "#   STATE       KIND             BLOCKED BY  TITLE\n" +
      "01  resolved    task             -           Lay the base\n" +
      "02  frontier    ready-for-agent  -           Raise the walls\n" +
      "03  blocked     ready-for-agent  01, *02*    Roof it\n" +
      "10  claimed 3h  -                -           Paint\n" +
      "11  triage      needs-info       -           Garden?\n" +
      "12  wontfix     -                -           Pool\n" +
      "6 tickets: 1 frontier, 1 claimed, 1 blocked, 1 triage, 1 resolved, 1 wontfix\n",
    stderr: "",
    code: 0,
  });
});

void test("an unparseable ticket is listed by file, blocks its dependents and is warned about", async (t) => {
  const root = tree(t, {
    "tracker/plans/issues/01-broken.md": "# Broken\nStatus: open\nBlocked by: none\nOwner: x\n",
    "tracker/plans/issues/02-on-broken.md": ticket({ title: "On broken", blockedBy: "01, 07" }),
    "elsewhere/readme.txt": "",
  });
  const result = await pocket(["list", "../tracker/plans"], { cwd: join(root, "elsewhere") });
  assert.deepEqual(result, {
    stdout:
      "#   STATE        KIND  BLOCKED BY  TITLE\n" +
      "01  unparseable  -     -           issues/01-broken.md\n" +
      "02  blocked      -     *01*, *07*  On broken\n" +
      "2 tickets: 1 blocked, 1 unparseable\n",
    stderr: "warning: issues/01-broken.md: unparseable: line 4: unknown key Owner\n",
    code: 0,
  });
});

function mixedEffort(t: Parameters<typeof tree>[0]): string {
  return tree(t, {
    "issues/01-done.md": ticket({ title: "Done", status: "resolved" }),
    "issues/02-free.md": ticket({ title: "Free" }),
    "issues/03-held.md": ticket({ title: "Held", claim: "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z" }),
    "issues/04-raw.md": ticket({ title: "Raw", role: "needs-triage" }),
    "issues/05-dropped.md": ticket({ title: "Dropped", status: "out-of-scope" }),
    "issues/06-broken.md": "no title line\n",
  });
}

void test("list --open drops closed tickets and keeps unparseable ones, which might be open", async (t) => {
  const result = await pocket(["list", "--open"], { cwd: mixedEffort(t) });
  assert.equal(
    result.stdout,
    "#   STATE        KIND          BLOCKED BY  TITLE\n" +
      "02  frontier     -             -           Free\n" +
      "03  claimed 3h   -             -           Held\n" +
      "04  triage       needs-triage  -           Raw\n" +
      "06  unparseable  -             -           issues/06-broken.md\n" +
      "4 tickets: 1 frontier, 1 claimed, 1 triage, 1 unparseable\n",
  );
});

void test("list --state keeps only the named states", async (t) => {
  const result = await pocket(["list", "--state", "out-of-scope,claimed"], { cwd: mixedEffort(t) });
  assert.equal(
    result.stdout,
    "#   STATE         KIND  BLOCKED BY  TITLE\n" +
      "03  claimed 3h    -     -           Held\n" +
      "05  out-of-scope  -     -           Dropped\n" +
      "2 tickets: 1 claimed, 1 out-of-scope\n",
  );
});

void test("list --state with an unknown state is a usage error naming the states", async (t) => {
  const result = await pocket(["list", "--state", "frontier,done"], { cwd: mixedEffort(t) });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: list: unknown state done (states: frontier, claimed, blocked, triage, unparseable, resolved, wontfix, out-of-scope, superseded, moved)\n" +
      "try: pocket list --state frontier,blocked\n",
    code: 2,
  });
});

void test("a filter that matches nothing prints the header and a zero footer", async (t) => {
  const result = await pocket(["list", "--state", "moved"], { cwd: mixedEffort(t) });
  assert.equal(result.stdout, "#  STATE  KIND  BLOCKED BY  TITLE\n0 tickets\n");
});

void test("titles are cut to the terminal width on a tty and left whole when piped", async (t) => {
  const root = tree(t, {
    "issues/01-long.md": ticket({ title: "Replace every fence post along the north side" }),
    "issues/02-short.md": ticket({ title: "Gate" }),
  });
  const tty = await pocket(["list"], { cwd: root, width: 40 });
  assert.equal(
    tty.stdout,
    "#   STATE     KIND  BLOCKED BY  TITLE\n" +
      "01  frontier  -     -           Replace…\n" +
      "02  frontier  -     -           Gate\n" +
      "2 tickets: 2 frontier\n",
  );
  const piped = await pocket(["list"], { cwd: root });
  assert.equal(
    piped.stdout,
    "#   STATE     KIND  BLOCKED BY  TITLE\n" +
      "01  frontier  -     -           Replace every fence post along the north side\n" +
      "02  frontier  -     -           Gate\n" +
      "2 tickets: 2 frontier\n",
  );
});

void test("list --json gives one object per ticket with state and openBlockers, and counts for every state", async (t) => {
  const root = tree(t, {
    "issues/01-done.md": ticket({ title: "Done", type: "task", status: "resolved" }),
    "issues/02-free.md": ticket({ title: "Free", role: "ready-for-human" }),
    "issues/03-waits.md": ticket({ title: "Waits", blockedBy: "01, 02" }),
    "issues/04-broken.md": "no title line\n",
  });
  const result = await pocket(["list", "--json", "--state", "resolved,blocked,unparseable"], {
    cwd: root,
  });
  assert.deepEqual(JSON.parse(result.stdout), {
    pocket: 1,
    command: "list",
    ok: true,
    warnings: ['issues/04-broken.md: unparseable: line 1: expected "# <title>"'],
    effort: root,
    tickets: [
      {
        ticket: 1,
        file: "issues/01-done.md",
        title: "Done",
        state: "resolved",
        kind: "task",
        blockedBy: [],
        openBlockers: [],
        claim: null,
      },
      {
        ticket: 3,
        file: "issues/03-waits.md",
        title: "Waits",
        state: "blocked",
        kind: null,
        blockedBy: [1, 2],
        openBlockers: [2],
        claim: null,
      },
      {
        ticket: 4,
        file: "issues/04-broken.md",
        title: null,
        state: "unparseable",
        kind: null,
        blockedBy: [],
        openBlockers: [],
        claim: null,
      },
    ],
    counts: {
      frontier: 0,
      claimed: 0,
      blocked: 1,
      triage: 0,
      unparseable: 1,
      resolved: 1,
      wontfix: 0,
      "out-of-scope": 0,
      superseded: 0,
      moved: 0,
    },
  });
});

void test("a claimed ticket's STATE carries the claim's age, and --json the claim", async (t) => {
  const root = tree(t, {
    "issues/01-held.md": ticket({ title: "Held", claim: "Pat Doe [a1b2c3d4] 2026-11-18T12:00Z" }),
    "issues/02-free.md": ticket({ title: "Free" }),
  });
  const result = await pocket(["list"], { cwd: root });
  assert.equal(
    result.stdout,
    "#   STATE        KIND  BLOCKED BY  TITLE\n" +
      "01  claimed 30d  -     -           Held\n" +
      "02  frontier     -     -           Free\n" +
      "2 tickets: 1 frontier, 1 claimed\n",
  );
  const json = JSON.parse((await pocket(["list", "--json"], { cwd: root })).stdout) as {
    tickets: { state: string; claim: unknown }[];
  };
  assert.deepEqual(
    json.tickets.map(({ state, claim }) => ({ state, claim })),
    [
      {
        state: "claimed",
        claim: { human: "Pat Doe", session: "a1b2c3d4", time: "2026-11-18T12:00Z", age: "30d" },
      },
      { state: "frontier", claim: null },
    ],
  );
});
