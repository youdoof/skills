import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

const SESSION_ENV = { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-5e6f-7a8b-9c0d-ffffffffffff" };
const MINE = "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z";

const read = (root: string, file: string): string => readFileSync(join(root, file), "utf8");

void test("close wontfix writes the note under ## Answer, sets Closed and clears Claim and Role", async (t) => {
  const root = tree(t, {
    "spec.md": "# Garden\n",
    "issues/01-pond.md": ticket({
      title: "Dig a pond",
      role: "ready-for-agent",
      claim: MINE,
      body: "## What to build\n\nA pond.\n",
    }),
    "issues/02-fence.md": ticket({ title: "Build the fence" }),
  });
  const before = read(root, "issues/02-fence.md");
  const result = await pocket(["close", "1", "wontfix", "-m", "Too much shade for a pond."], {
    cwd: root,
    env: SESSION_ENV,
  });
  assert.deepEqual(result, { stdout: "closed 01 wontfix\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/01-pond.md"),
    "# Dig a pond\n\nStatus: wontfix\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-18\n\n" +
      "## What to build\n\nA pond.\n\n## Answer\n\nToo much shade for a pond.\n",
  );
  assert.equal(read(root, "issues/02-fence.md"), before);
});

const MAP =
  "# Garden\n\n## Destination\n\nA vegetable garden.\n\n" +
  "## Decisions so far\n\n## Out of scope\n\n- Fruit trees\n\n## Notes\n\nNone yet.\n";

void test("close out-of-scope appends the line to the map's Out of scope and unblocks dependents with a flag", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/03-pond.md": ticket({ title: "Where does the pond go?", type: "research" }),
    "issues/04-fish.md": ticket({ title: "Stock the pond", type: "task", blockedBy: "03" }),
  });
  const result = await pocket(
    ["close", "3", "out-of-scope", "-m", "Ponds are beyond a vegetable garden.", "--json"],
    { cwd: root, env: SESSION_ENV },
  );
  assert.equal(result.code, 0, result.stderr);
  const envelope = JSON.parse(result.stdout) as Record<string, unknown>;
  assert.deepEqual(envelope["changed"], [
    { file: "issues/03-pond.md", action: "closed" },
    { file: "map.md", action: "out-of-scope-added" },
  ]);
  assert.equal(
    envelope["mapLine"],
    "- [Where does the pond go?](issues/03-pond.md): Ponds are beyond a vegetable garden.",
  );
  assert.equal(
    read(root, "issues/03-pond.md"),
    "# Where does the pond go?\n\nType: research\nStatus: out-of-scope\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-18\n\n" +
      "## What to build\n\nSomething.\n\n## Answer\n\nPonds are beyond a vegetable garden.\n",
  );
  assert.equal(
    read(root, "map.md"),
    "# Garden\n\n## Destination\n\nA vegetable garden.\n\n## Decisions so far\n\n## Out of scope\n\n- Fruit trees\n" +
      "- [Where does the pond go?](issues/03-pond.md): Ponds are beyond a vegetable garden.\n\n" +
      "## Notes\n\nNone yet.\n",
  );
  assert.equal(
    (await pocket(["frontier"], { cwd: root })).stdout,
    "04  task  !03 out-of-scope  Stock the pond\n",
  );
});

void test("the out-of-scope text receipt names the map line", async (t) => {
  const root = tree(t, {
    "map.md": "# Garden\n\n## Out of scope\n",
    "issues/03-pond.md": ticket({ title: "Pond", type: "research" }),
  });
  const result = await pocket(["close", "3", "out-of-scope", "-m", "No ponds."], {
    cwd: root,
    env: SESSION_ENV,
  });
  assert.deepEqual(result, {
    stdout: "closed 03 out-of-scope; map: +1 out of scope\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    read(root, "map.md"),
    "# Garden\n\n## Out of scope\n\n- [Pond](issues/03-pond.md): No ponds.\n",
  );
});

void test("close superseded <M> records Superseded by and notes it under ## Answer", async (t) => {
  const root = tree(t, {
    "issues/05-hose.md": ticket({ title: "Buy a hose", role: "needs-triage" }),
    "issues/12-drip.md": ticket({ title: "Lay drip irrigation" }),
  });
  const result = await pocket(["close", "5", "superseded", "12"], { cwd: root, env: SESSION_ENV });
  assert.deepEqual(result, { stdout: "closed 05 superseded by 12\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/05-hose.md"),
    "# Buy a hose\n\nStatus: superseded\nSuperseded by: 12\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-18\n\n" +
      "## What to build\n\nSomething.\n\n## Answer\n\nSuperseded by 12.\n",
  );
});

void test("close moved <target> -m records Moved to and the given note", async (t) => {
  const root = tree(t, { "issues/06-shed.md": ticket({ title: "Build a shed" }) });
  const result = await pocket(
    [
      "close",
      "6",
      "moved",
      "../workshop/issues/02-shed.md",
      "-m",
      "The workshop effort owns sheds.",
    ],
    { cwd: root, env: SESSION_ENV },
  );
  assert.deepEqual(result, {
    stdout: "closed 06 moved to ../workshop/issues/02-shed.md\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    read(root, "issues/06-shed.md"),
    "# Build a shed\n\nStatus: moved\nMoved to: ../workshop/issues/02-shed.md\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-18\n\n" +
      "## What to build\n\nSomething.\n\n## Answer\n\nThe workshop effort owns sheds.\n",
  );
});

const refusals: [string, string[], string][] = [
  [
    "an unknown reason",
    ["close", "1", "done", "-m", "x"],
    "pocket: close 1: unknown reason done (wontfix, out-of-scope, superseded, moved)\n" +
      "try: pocket close --help\n",
  ],
  [
    "resolved as a reason",
    ["close", "1", "resolved", "-m", "x"],
    "pocket: close 1: resolved is not a close reason; resolve records an answer\n" +
      'try: echo "<answer>" | pocket resolve 1\n',
  ],
  [
    "superseded without its target",
    ["close", "1", "superseded"],
    "pocket: close 1: superseded needs the ticket that supersedes it\n" +
      "try: pocket close 1 superseded <M>\n",
  ],
  [
    "superseded by something other than a ticket number",
    ["close", "1", "superseded", "../other/issues/03-x.md"],
    "pocket: close 1: superseded needs a ticket number of this effort, not ../other/issues/03-x.md\n" +
      "try: pocket close 1 moved ../other/issues/03-x.md\n",
  ],
  [
    "moved without its target",
    ["close", "1", "moved", "-m", "x"],
    "pocket: close 1: moved needs where the work went (a path or URL)\n" +
      "try: pocket close 1 moved <target>\n",
  ],
  [
    "a target for a reason that takes none",
    ["close", "1", "wontfix", "2", "-m", "x"],
    "pocket: close 1: wontfix takes no target\n" + 'try: pocket close 1 wontfix -m "<line>"\n',
  ],
  [
    "wontfix without -m",
    ["close", "1", "wontfix"],
    "pocket: close 1: wontfix needs a one-line note\n" +
      'try: pocket close 1 wontfix -m "<line>"\n',
  ],
  [
    "out-of-scope with an empty -m",
    ["close", "1", "out-of-scope", "-m", "  "],
    "pocket: close 1: out-of-scope needs a one-line note\n" +
      'try: pocket close 1 out-of-scope -m "<line>"\n',
  ],
  [
    "a note of more than one line",
    ["close", "1", "wontfix", "-m", "one\ntwo"],
    "pocket: close 1: the note must be one line\n" + 'try: pocket close 1 wontfix -m "<line>"\n',
  ],
  [
    "a note that is a heading",
    ["close", "1", "wontfix", "-m", "## Comments"],
    "pocket: close 1: the note is a heading line; it would split ## Answer\n" +
      'try: pocket close 1 wontfix -m "<line>"\n',
  ],
];

for (const [name, argv, stderr] of refusals) {
  void test(`close refuses ${name} and writes nothing`, async (t) => {
    const root = tree(t, {
      "issues/01-pond.md": ticket({ title: "Dig a pond" }),
      "issues/02-fence.md": ticket({ title: "Build the fence" }),
    });
    const before = treeDigest(root);
    const result = await pocket(argv, { cwd: root, env: SESSION_ENV });
    assert.deepEqual(result, { stdout: "", stderr, code: 2 });
    assert.equal(treeDigest(root), before);
  });
}

const lockedRefusals: [string, Record<string, string>, string[], string][] = [
  [
    "another Holder's claim, naming them, its age and --take-over",
    {
      "issues/01-pond.md": ticket({
        title: "Dig a pond",
        claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
      }),
    },
    ["close", "1", "wontfix", "-m", "No."],
    "pocket: close 1: claimed by Sam Roe [e5f6a7b8] 3h ago\n" +
      'try: pocket close 1 wontfix -m "<line>" --take-over\n',
  ],
  [
    "a ticket that is already closed, naming reopen",
    {
      "issues/01-pond.md": ticket({
        title: "Dig a pond",
        status: "resolved",
        body: "## Answer\n\nDug.\n",
      }),
    },
    ["close", "1", "wontfix", "-m", "No."],
    "pocket: close 1: ticket is resolved\ntry: pocket reopen 01\n",
  ],
  [
    "superseded by a number that is not a ticket of the effort",
    { "issues/01-pond.md": ticket({ title: "Dig a pond" }) },
    ["close", "1", "superseded", "9"],
    "pocket: close 1: superseded by 09, which is not a ticket of this effort\ntry: pocket list\n",
  ],
  [
    "superseded by itself",
    { "issues/01-pond.md": ticket({ title: "Dig a pond" }) },
    ["close", "1", "superseded", "01"],
    "pocket: close 1: a ticket cannot supersede itself\ntry: pocket list\n",
  ],
  [
    "out-of-scope when the map has no findable ## Out of scope heading",
    {
      "map.md": "# Garden\n\n## Out Of Scope\n\n- Ponds\n",
      "issues/01-pond.md": ticket({ title: "Dig a pond" }),
    },
    ["close", "1", "out-of-scope", "-m", "No ponds."],
    'pocket: close 1: map.md: no "## Out of scope" heading; the out-of-scope line would be dropped\n' +
      'try: add one "## Out of scope" heading to map.md, then: pocket close 1 out-of-scope -m "<line>"\n',
  ],
  [
    "a ticket that already has ## Answer",
    { "issues/01-pond.md": ticket({ title: "Dig a pond", body: "## Answer\n\nStale.\n" }) },
    ["close", "1", "wontfix", "-m", "No."],
    "pocket: close 1: issues/01-pond.md already has ## Answer\n" +
      'try: rename or remove it by hand, then: pocket close 1 wontfix -m "<line>"\n',
  ],
];

for (const [name, files, argv, stderr] of lockedRefusals) {
  void test(`close refuses ${name} and writes nothing`, async (t) => {
    const root = tree(t, files);
    const before = treeDigest(root);
    const result = await pocket(argv, { cwd: root, env: SESSION_ENV });
    assert.deepEqual(result, { stdout: "", stderr, code: 1 });
    assert.equal(treeDigest(root), before);
  });
}

void test("close --take-over closes a ticket another Holder claimed", async (t) => {
  const root = tree(t, {
    "issues/01-pond.md": ticket({
      title: "Dig a pond",
      claim: "Sam Roe [e5f6a7b8] 2026-12-18T09:00Z",
    }),
  });
  const result = await pocket(["close", "1", "wontfix", "-m", "No.", "--take-over"], {
    cwd: root,
    env: SESSION_ENV,
  });
  assert.deepEqual(result, { stdout: "closed 01 wontfix\n", stderr: "", code: 0 });
  assert.equal(
    read(root, "issues/01-pond.md"),
    ticket({
      title: "Dig a pond",
      status: "wontfix",
      closed: "2026-12-18",
      body: "## What to build\n\nSomething.\n\n## Answer\n\nNo.\n",
    }),
  );
});

void test("after closes for every reason, check finds the tickets and the map clean", async (t) => {
  const root = tree(t, {
    "map.md": MAP,
    "issues/01-pond.md": ticket({ title: "Dig a pond", type: "research" }),
    "issues/02-hose.md": ticket({ title: "Buy a hose", role: "needs-info" }),
    "issues/03-drip.md": ticket({ title: "Lay drip", type: "task" }),
    "issues/04-shed.md": ticket({ title: "Build a shed", type: "task", claim: MINE }),
    "issues/05-gate.md": ticket({ title: "Hang the gate", type: "task" }),
    "issues/06-paint.md": ticket({ title: "Paint", type: "task", blockedBy: "01, 02, 04, 05" }),
  });
  const runs = [
    ["close", "1", "out-of-scope", "-m", "No ponds."],
    ["close", "2", "superseded", "3"],
    ["close", "4", "moved", "https://example.org/workshop/2"],
    ["close", "5", "wontfix", "-m", "The old gate is fine."],
  ];
  for (const argv of runs) {
    const result = await pocket(argv, { cwd: root, env: SESSION_ENV });
    assert.equal(result.code, 0, result.stderr);
  }
  const check = await pocket(["check"], { cwd: root });
  assert.equal(check.code, 0, check.stdout + check.stderr);
  assert.equal(check.stderr, "");
  assert.equal(
    (await pocket(["frontier"], { cwd: root })).stdout,
    "03  task  Lay drip\n06  task  !01 out-of-scope  !02 superseded  !04 moved  !05 wontfix  Paint\n",
  );
});
