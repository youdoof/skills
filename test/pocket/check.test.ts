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
