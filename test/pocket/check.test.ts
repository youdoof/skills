import assert from "node:assert/strict";
import { test } from "node:test";
import { FINDINGS, type Finding } from "../../skills/pocket/scripts/check.ts";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";
import { rows as legacyRows } from "./legacy-rows.ts";

void test("check on a clean effort reports no findings and exits 0", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base" }),
    "issues/02-walls.md": ticket({ title: "Walls", blockedBy: "01" }),
  });
  const result = await pocket(["check"], { cwd: root });
  assert.deepEqual(result, { stdout: "check: no findings\n", stderr: "", code: 0 });
});

void test("an unknown blocker is an error: one line per finding, then counts, exit 1", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base", blockedBy: "09" }),
  });
  const result = await pocket(["check"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "issues/01-base.md:4: error unknown-blocker: blocked by 09, which is not a ticket here\n" +
      "check: 1 error, 0 warnings\n",
    stderr: "",
    code: 1,
  });
});

void test("a ticket unreadable only for a header key reports that key, not unparseable", async (t) => {
  const root = tree(t, {
    "issues/11-fence.md":
      "# Fence\nStatus: open\nBlocked by: none\nOwner: Pat\nCreated: 2026-12-01\n\nBody.\n",
  });
  const result = await pocket(["check"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "issues/11-fence.md:4: error unknown-key: unknown key Owner\n" +
      "check: 1 error, 0 warnings\n",
    stderr: "",
    code: 1,
  });
});

void test("warnings alone exit 0", async (t) => {
  const root = tree(t, {
    "issues/01-lawn.md": "# Lawn\nStatus: open\nBlocked by: none\n\nBody.\n",
  });
  const result = await pocket(["check"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "issues/01-lawn.md: warning missing-created: no Created date\n" +
      "check: 0 errors, 1 warning\n",
    stderr: "",
    code: 0,
  });
});

/** A map with the five standard headings; `decisions` fills Decisions so far (line 13 on). */
function map({ decisions = "" }: { decisions?: string }): string {
  return [
    "# Map: a garden",
    "",
    "## Destination",
    "",
    "A garden.",
    "",
    "## Notes",
    "",
    "- See [the glossary](GLOSSARY.md).",
    "",
    "## Decisions so far",
    "",
    decisions,
    "",
    "## Not yet specified",
    "",
    "## Out of scope",
    "",
    "- A pool.",
    "",
  ].join("\n");
}

void test("check takes several efforts by name and labels each finding with its effort", async (t) => {
  const root = tree(t, {
    ".scratch/plans/a/issues/01-one.md": ticket({ title: "One" }),
    ".scratch/plans/b/issues/01-one.md": ticket({ title: "One", blockedBy: "04" }),
    ".scratch/plans/b/map.md": "# Map: b\n",
  });
  const result = await pocket(["check", "plans/a", "plans/b", "--json"], { cwd: root });
  const envelope = JSON.parse(result.stdout) as { findings: Finding[]; counts: unknown };
  assert.equal(result.code, 1);
  assert.deepEqual(
    envelope.findings.map((f) => `${f.effort} ${f.file} ${f.code}`),
    [
      "plans/b issues/01-one.md unknown-blocker",
      ...["Destination", "Notes", "Decisions so far", "Not yet specified", "Out of scope"].map(
        () => "plans/b map.md missing-map-heading",
      ),
    ],
  );
  assert.deepEqual(envelope.counts, { error: 1, warning: 5 });
  const text = await pocket(["check", "plans/a", "plans/b"], { cwd: root });
  assert.equal(
    text.stdout.split("\n")[0],
    ".scratch/plans/b/issues/01-one.md:4: error unknown-blocker: blocked by 04, which is not a ticket here",
  );
});

void test("check on a path that is not an effort is refused", async (t) => {
  const root = tree(t, { "issues/01-one.md": ticket({ title: "One" }), "notes/x.txt": "" });
  const result = await pocket(["check", "notes"], { cwd: root });
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      "pocket: check: not an effort: notes, and no tracker root was found\n" +
      "try: pocket -e <path> check\n",
    code: 1,
  });
});

const ANSWER = "## Answer\n\nDone.\n";

interface Expected {
  severity: "error" | "warning";
  ticket: number | null;
  file: string;
  line: number | null;
  message: string;
  fixable: boolean;
}

interface Case {
  code: string;
  name: string;
  files: Record<string, string>;
  /** Every finding of `code` the effort should produce, in order. */
  expect: Expected[];
}

/** One row per finding code: an effort that triggers it, and the findings. */
const cases: Case[] = [
  {
    code: "unknown-blocker",
    name: "a blocker number with no ticket file",
    files: { "issues/03-roof.md": ticket({ title: "Roof", blockedBy: "02, 07" }) },
    expect: [
      {
        severity: "error",
        ticket: 3,
        file: "issues/03-roof.md",
        line: 4,
        message: "blocked by 02, which is not a ticket here",
        fixable: false,
      },
      {
        severity: "error",
        ticket: 3,
        file: "issues/03-roof.md",
        line: 4,
        message: "blocked by 07, which is not a ticket here",
        fixable: false,
      },
    ],
  },
  {
    code: "self-block",
    name: "a ticket listing itself as a blocker",
    files: {
      "issues/04-loop.md": ticket({ title: "Loop", role: "ready-for-agent", blockedBy: "04" }),
    },
    expect: [
      {
        severity: "error",
        ticket: 4,
        file: "issues/04-loop.md",
        line: 5,
        message: "blocks itself",
        fixable: false,
      },
    ],
  },
  {
    code: "cycle",
    name: "tickets that block each other round a loop",
    files: {
      "issues/01-a.md": ticket({ title: "A" }),
      "issues/02-b.md": ticket({ title: "B", blockedBy: "01, 05" }),
      "issues/03-c.md": ticket({ title: "C", blockedBy: "02" }),
      "issues/05-d.md": ticket({ title: "D", blockedBy: "03" }),
    },
    expect: [
      {
        severity: "error",
        ticket: 2,
        file: "issues/02-b.md",
        line: 4,
        message: "blocker cycle: 02 → 05 → 03 → 02",
        fixable: false,
      },
    ],
  },
  {
    code: "duplicate-number",
    name: "two files with one number",
    files: {
      "issues/06-paint.md": ticket({ title: "Paint" }),
      "issues/006-varnish.md": ticket({ title: "Varnish" }),
    },
    expect: [
      {
        severity: "error",
        ticket: 6,
        file: "issues/006-varnish.md",
        line: null,
        message: "ticket number 06 is also used by issues/06-paint.md",
        fixable: false,
      },
      {
        severity: "error",
        ticket: 6,
        file: "issues/06-paint.md",
        line: null,
        message: "ticket number 06 is also used by issues/006-varnish.md",
        fixable: false,
      },
    ],
  },
  {
    code: "closed-with-role",
    name: "a Role left on a closed ticket",
    files: {
      "issues/07-gate.md": ticket({
        title: "Gate",
        role: "ready-for-agent",
        status: "resolved",
        body: ANSWER,
      }),
    },
    expect: [
      {
        severity: "error",
        ticket: 7,
        file: "issues/07-gate.md",
        line: 3,
        message: "Role ready-for-agent on a closed ticket",
        fixable: false,
      },
    ],
  },
  {
    code: "closed-with-claim",
    name: "a Claim left on a closed ticket",
    files: {
      "issues/08-path.md": ticket({
        title: "Path",
        status: "wontfix",
        claim: "Pat Doe [a1b2c3d4] 2026-12-17T09:00Z",
        body: ANSWER,
      }),
    },
    expect: [
      {
        severity: "error",
        ticket: 8,
        file: "issues/08-path.md",
        line: 5,
        message: "Claim on a closed ticket (Pat Doe [a1b2c3d4])",
        fixable: false,
      },
    ],
  },
  {
    code: "missing-answer",
    name: "a closed ticket with no ## Answer",
    files: {
      "issues/09-pond.md": ticket({ title: "Pond", status: "resolved" }),
      "issues/10-well.md": ticket({ title: "Well", status: "resolved", body: ANSWER }),
    },
    expect: [
      {
        severity: "error",
        ticket: 9,
        file: "issues/09-pond.md",
        line: null,
        message: "closed (resolved) with no ## Answer section",
        fixable: false,
      },
    ],
  },
  {
    code: "unknown-key",
    name: "a header key outside the format",
    files: {
      "issues/11-fence.md":
        "# Fence\nStatus: open\nBlocked by: none\nOwner: Pat\nCreated: 2026-12-01\n\nBody.\n",
    },
    expect: [
      {
        severity: "error",
        ticket: 11,
        file: "issues/11-fence.md",
        line: 4,
        message: "unknown key Owner",
        fixable: false,
      },
    ],
  },
  {
    code: "bad-key-order",
    name: "header keys out of the fixed order",
    files: {
      "issues/12-shed.md": "# Shed\nBlocked by: none\nStatus: open\nCreated: 2026-12-01\n\nBody.\n",
    },
    expect: [
      {
        severity: "warning",
        ticket: 12,
        file: "issues/12-shed.md",
        line: 3,
        message:
          "Status comes after Blocked by (order: Type, Role, Status, Superseded by, Moved to, Blocked by, Claim, Created, Closed)",
        fixable: true,
      },
    ],
  },
  {
    code: "unparseable",
    name: "a ticket the reader cannot read for another reason",
    files: {
      "issues/13-gate.md": "# Gate\nStatus: maybe\nBlocked by: none\n\nBody.\n",
      "issues/14-arch.md": "# Arch\nStatus: open\nBlocked by: none\nnot a key line\n\nBody.\n",
    },
    expect: [
      {
        severity: "error",
        ticket: 13,
        file: "issues/13-gate.md",
        line: null,
        message: "unparseable: Status: unknown maybe",
        fixable: false,
      },
      {
        severity: "error",
        ticket: 14,
        file: "issues/14-arch.md",
        line: 4,
        message: 'unparseable: expected "Key: value"',
        fixable: false,
      },
    ],
  },
  {
    code: "stale-claim",
    name: "a claim older than 7 days",
    files: {
      "issues/15-old.md": ticket({ title: "Old", claim: "Pat Doe [a1b2c3d4] 2026-12-10T11:00Z" }),
      "issues/16-recent.md": ticket({
        title: "Recent",
        claim: "Sam Roe [e5f6a7b8] 2026-12-12T09:00Z",
      }),
    },
    expect: [
      {
        severity: "warning",
        ticket: 15,
        file: "issues/15-old.md",
        line: 5,
        message: "claimed by Pat Doe [a1b2c3d4] 8d ago",
        fixable: false,
      },
    ],
  },
  {
    code: "missing-created",
    name: "a ticket with no Created date",
    files: { "issues/17-lawn.md": "# Lawn\nStatus: open\nBlocked by: none\n\nBody.\n" },
    expect: [
      {
        severity: "warning",
        ticket: 17,
        file: "issues/17-lawn.md",
        line: null,
        message: "no Created date",
        fixable: false,
      },
    ],
  },
  {
    code: "closed-date",
    name: "Closed on an open ticket, or missing on a closed one",
    files: {
      "issues/18-open.md": ticket({ title: "Open", closed: "2026-12-10" }),
      "issues/19-shut.md":
        "# Shut\nStatus: resolved\nBlocked by: none\nCreated: 2026-12-01\n\n## Answer\n\nDone.\n",
    },
    expect: [
      {
        severity: "error",
        ticket: 18,
        file: "issues/18-open.md",
        line: 6,
        message: "Closed on an open ticket",
        fixable: false,
      },
      {
        severity: "error",
        ticket: 19,
        file: "issues/19-shut.md",
        line: null,
        message: "closed (resolved) with no Closed date",
        fixable: false,
      },
    ],
  },
  {
    code: "closing-target",
    name: "Superseded by or Moved to that does not match Status",
    files: {
      "issues/20-old.md": ticket({ title: "Old", status: "superseded", body: ANSWER }),
      "issues/21-here.md": ticket({ title: "Here", movedTo: "elsewhere/22-there.md" }),
    },
    expect: [
      {
        severity: "error",
        ticket: 20,
        file: "issues/20-old.md",
        line: null,
        message: "superseded with no Superseded by",
        fixable: false,
      },
      {
        severity: "error",
        ticket: 21,
        file: "issues/21-here.md",
        line: 4,
        message: "Moved to on a ticket that is open",
        fixable: false,
      },
    ],
  },
  {
    code: "blocker-order",
    name: "blockers not ascending and deduplicated",
    files: {
      "issues/01-a.md": ticket({ title: "A" }),
      "issues/03-c.md": ticket({ title: "C" }),
      "issues/04-d.md": ticket({ title: "D", blockedBy: "03, 01, 03" }),
    },
    expect: [
      {
        severity: "warning",
        ticket: 4,
        file: "issues/04-d.md",
        line: 4,
        message: "Blocked by should read 01, 03",
        fixable: false,
      },
    ],
  },
  {
    code: "broken-map-link",
    name: "a map link to a ticket file that does not exist",
    files: {
      "map.md": map({
        decisions: "- [Gate](issues/02-gate.md): open it\n- [Roof](issues/09-roof.md#answer): flat",
      }),
      "issues/02-gate.md": ticket({
        title: "Gate",
        type: "grilling",
        status: "resolved",
        body: ANSWER,
      }),
    },
    expect: [
      {
        severity: "error",
        ticket: 9,
        file: "map.md",
        line: 14,
        message: "link to issues/09-roof.md, which does not exist",
        fixable: false,
      },
    ],
  },
  {
    code: "missing-map-heading",
    name: "a standard map heading that is absent",
    files: { "map.md": map({}).replace("## Not yet specified\n\n", "") },
    expect: [
      {
        severity: "warning",
        ticket: null,
        file: "map.md",
        line: null,
        message: 'no "## Not yet specified" heading',
        fixable: false,
      },
    ],
  },
  {
    code: "misspelled-map-heading",
    name: "a standard map heading spelled differently",
    files: {
      "map.md": map({})
        .replace("## Decisions so far", "## Decisions So Far")
        .replace("## Out of scope", "## Out of scop"),
    },
    expect: [
      {
        severity: "warning",
        ticket: null,
        file: "map.md",
        line: 11,
        message: '"## Decisions So Far" should read "## Decisions so far"',
        fixable: false,
      },
      {
        severity: "warning",
        ticket: null,
        file: "map.md",
        line: 17,
        message: '"## Out of scop" should read "## Out of scope"',
        fixable: false,
      },
    ],
  },
  {
    code: "missing-decision-pointer",
    name: "a resolved Decision ticket the map does not point at",
    files: {
      "map.md": map({ decisions: "- [Gate](issues/02-gate.md): open it" }),
      "issues/02-gate.md": ticket({
        title: "Gate",
        type: "grilling",
        status: "resolved",
        body: ANSWER,
      }),
      "issues/03-roof.md": ticket({
        title: "Roof",
        type: "research",
        status: "resolved",
        body: ANSWER,
      }),
      "issues/04-door.md": ticket({ title: "Door", type: "task", status: "wontfix", body: ANSWER }),
      "issues/05-wall.md": ticket({ title: "Wall", status: "resolved", body: ANSWER }),
    },
    expect: [
      {
        severity: "warning",
        ticket: 3,
        file: "map.md",
        line: 11,
        message: "resolved decision 03 has no pointer under ## Decisions so far",
        fixable: false,
      },
    ],
  },
];

for (const { code, name, files, expect } of cases) {
  void test(`check finds ${code}: ${name}`, async (t) => {
    const root = tree(t, files);
    const result = await pocket(["check", "--json"], { cwd: root });
    const envelope = JSON.parse(result.stdout) as { ok: boolean; findings: Finding[] };
    const errors = envelope.findings.some((f) => f.severity === "error");
    assert.equal(result.code, errors ? 1 : 0);
    assert.equal(envelope.ok, !errors);
    assert.deepEqual(
      envelope.findings.filter((f) => f.code === code),
      expect.map((e) => ({ ...e, code, effort: root })),
    );
  });
}

void test("every registered finding code has a case that triggers it", () => {
  const covered = new Set([...cases.map((c) => c.code), ...legacyRows.flatMap((r) => r.codes)]);
  assert.deepEqual(
    Object.keys(FINDINGS).filter((code) => !covered.has(code)),
    [],
  );
});
