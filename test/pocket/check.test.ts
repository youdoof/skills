import assert from "node:assert/strict";
import { test } from "node:test";
import { FINDINGS, type Finding } from "../../skills/pocket/scripts/check.ts";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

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
      "issues/01-base.md:3: error unknown-blocker: blocked by 09, which is not a ticket here\n" +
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
        line: 3,
        message: "blocked by 02, which is not a ticket here",
        fixable: false,
      },
      {
        severity: "error",
        ticket: 3,
        file: "issues/03-roof.md",
        line: 3,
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
        line: 4,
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
        line: 3,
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
        line: 2,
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
        line: 4,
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
        severity: "error",
        ticket: 12,
        file: "issues/12-shed.md",
        line: 3,
        message:
          "Status comes after Blocked by (order: Type, Role, Status, Superseded by, Moved to, Blocked by, Claim, Created, Closed)",
        fixable: false,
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
        line: 4,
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
        line: 5,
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
        line: 3,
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
        line: 3,
        message: "Blocked by should read 01, 03",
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
      expect.map((e) => ({ ...e, code, effort: "." })),
    );
  });
}

void test("every registered finding code has a case that triggers it", () => {
  const covered = new Set(cases.map((c) => c.code));
  assert.deepEqual(
    Object.keys(FINDINGS).filter((code) => !covered.has(code)),
    [],
  );
});
