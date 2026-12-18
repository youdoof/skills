import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FINDINGS, type Code, type Finding } from "../../skills/pocket/scripts/check.ts";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";
import { BLOCKERS, rows, unparseableRows, type Fields } from "./legacy-rows.ts";

for (const row of rows) {
  void test(`legacy shape: ${row.name}`, async (t) => {
    const context = row.context ?? {};
    const root = tree(t, { ...context, [row.file]: row.input });
    const read = (file: string) => readFileSync(join(root, file), "utf8");

    const list = JSON.parse((await pocket(["list", "--json"], { cwd: root })).stdout) as {
      tickets: (Fields & { file: string })[];
    };
    const listed = list.tickets.find((x) => x.file === row.file);
    assert.ok(listed, `${row.file} listed`);
    const { title, state, kind, blockedBy } = listed;
    assert.deepEqual({ title, state, kind, blockedBy }, row.fields);

    const legacyShapes = row.codes.filter((code) => FINDINGS[code as Code].fixable).length;
    const number = String(Number(/(\d+)-/.exec(row.file)?.[1]));
    for (const argv of [["list"], ["show", number], ["frontier"]]) {
      const warned = (await pocket(argv, { cwd: root })).stderr
        .split("\n")
        .filter((line) => line.startsWith(`warning: ${row.file}: legacy: `));
      assert.equal(warned.length, legacyShapes, `${argv.join(" ")}: one warning per legacy shape`);
    }

    const checked = await pocket(["check", "--json"], { cwd: root });
    const { findings } = JSON.parse(checked.stdout) as { findings: Finding[] };
    const left = row.codes.filter((code) => !FINDINGS[code as Code].fixable);
    const errors = left.some((code) => FINDINGS[code as Code].severity === "error");
    assert.equal(checked.code, errors ? 1 : 0);
    assert.deepEqual(
      findings.map((f) => ({ file: f.file, code: f.code, severity: f.severity, fix: f.fixable })),
      row.codes.map((code) => ({
        file: row.file,
        code,
        severity: FINDINGS[code as Code].severity,
        fix: FINDINGS[code as Code].fixable,
      })),
    );

    const fixed = await pocket(["check", "--fix"], { cwd: root });
    assert.equal(fixed.code, errors ? 1 : 0, fixed.stderr);
    assert.equal(read(row.file), row.fixed);
    for (const [file, text] of Object.entries(context)) assert.equal(read(file), text);

    const digest = treeDigest(root);
    const again = await pocket(["check", "--fix"], { cwd: root });
    assert.equal(again.code, errors ? 1 : 0);
    assert.equal(treeDigest(root), digest, "--fix is idempotent");
    const after = await pocket(["check", "--json"], { cwd: root });
    const rest = (JSON.parse(after.stdout) as { findings: Finding[] }).findings;
    assert.deepEqual(
      rest.map((f) => f.code),
      left,
      "only findings --fix cannot repair are left",
    );
  });
}

for (const row of unparseableRows) {
  void test(`outside the legacy set, unparseable: ${row.name}`, async (t) => {
    const root = tree(t, {
      ...BLOCKERS,
      "issues/50-step.md": row.input,
      "issues/51-next.md": ticket({ title: "Next", blockedBy: "50" }),
    });
    const list = JSON.parse((await pocket(["list", "--json"], { cwd: root })).stdout) as {
      tickets: { ticket: number; state: string; title: string | null; blockedBy: number[] }[];
    };
    assert.deepEqual(
      list.tickets
        .filter((x) => x.ticket >= 50)
        .map(({ ticket, state, title, blockedBy }) => ({ ticket, state, title, blockedBy })),
      [
        { ticket: 50, state: "unparseable", title: null, blockedBy: [] },
        { ticket: 51, state: "blocked", title: "Next", blockedBy: [50] },
      ],
      "no fields guessed, and it blocks its dependents",
    );
    assert.equal((await pocket(["frontier"], { cwd: root })).stdout, "01  -  Base\n04  -  Frame\n");

    const checked = await pocket(["check", "--json"], { cwd: root });
    assert.equal(checked.code, 1);
    const { findings } = JSON.parse(checked.stdout) as { findings: Finding[] };
    assert.deepEqual(
      findings.map(({ code, file, line, message, fixable }) => ({
        code,
        file,
        line,
        message,
        fixable,
      })),
      [
        {
          code: "unparseable",
          file: "issues/50-step.md",
          line: row.line,
          message: `unparseable: ${row.reason}`,
          fixable: false,
        },
      ],
    );

    const digest = treeDigest(root);
    const fixed = await pocket(["check", "--fix"], { cwd: root });
    assert.equal(fixed.code, 1);
    assert.equal(treeDigest(root), digest, "--fix leaves it alone");
  });
}

void test("BLOCKERS fixture is canonical", async (t) => {
  const root = tree(t, BLOCKERS);
  assert.equal((await pocket(["check"], { cwd: root })).stdout, "check: no findings\n");
});

const LEGACY_CLAIMED = [
  "# 03: Roof",
  "",
  "Labels: wayfinder:task",
  "Type: task (AFK)",
  "Status: claimed",
  "Created: 2026-12-01",
  "",
  "Body.",
  "",
].join("\n");

void test("a legacy `Status: claimed` needs --take-over: its holder is unknown", async (t) => {
  const root = tree(t, { "issues/03-roof.md": LEGACY_CLAIMED });
  const digest = treeDigest(root);
  const shown = await pocket(["show", "3"], { cwd: root });
  assert.equal(shown.stdout.split("\n")[0], "03  claimed by an unknown holder");
  const result = await pocket(["claim", "3", "--as", "bot-7"], { cwd: root });
  assert.deepEqual(result, {
    stdout: "",
    stderr: "pocket: claim 3: claimed by an unknown holder\ntry: pocket claim 3 --take-over\n",
    code: 1,
  });
  assert.equal(treeDigest(root), digest);
});

void test("any CLI write to a legacy ticket rewrites it canonically", async (t) => {
  const root = tree(t, { "issues/03-roof.md": LEGACY_CLAIMED });
  const result = await pocket(["claim", "3", "--take-over", "--as", "bot-7"], {
    cwd: root,
    gitName: "Pat Doe",
  });
  assert.deepEqual(result, {
    stdout:
      "claimed 03 (Pat Doe [bot-7]; displaced an unknown holder, claimed at an unknown time)\n",
    stderr: "",
    code: 0,
  });
  assert.equal(
    readFileSync(join(root, "issues/03-roof.md"), "utf8"),
    "# Roof\n\nType: task\nStatus: open\nBlocked by: none\nClaim: Pat Doe [bot-7] 2026-12-18T12:00Z\nCreated: 2026-12-01\n\nBody.\n",
  );
});

void test("a bold-dialect ticket gets a header block on its first CLI write", async (t) => {
  const root = tree(t, {
    "issues/02-gate.md": "# 02: Gate\n\n**What to build:** A gate.\n\n**Status:** open\n",
  });
  const result = await pocket(["comment", "2", "-m", "Hinges ordered."], {
    cwd: root,
    env: { CLAUDE_CODE_SESSION_ID: "a1b2c3d4-0000" },
    gitName: "Pat Doe",
  });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(
    readFileSync(join(root, "issues/02-gate.md"), "utf8"),
    "# Gate\n\nStatus: open\nBlocked by: none\n\n**What to build:** A gate.\n\n" +
      "## Comments\n\n### Pat Doe [a1b2c3d4] 2026-12-18T12:00Z\n\nHinges ordered.\n",
  );
});

void test("check --fix prints one line per fixed file, then what is left", async (t) => {
  const root = tree(t, {
    "issues/01-base.md": ticket({ title: "Base" }),
    "issues/02-gate.md": "# 02: Gate\n\n**Status:** open\n",
  });
  const result = await pocket(["check", "--fix"], { cwd: root });
  assert.deepEqual(result, {
    stdout:
      "fixed issues/02-gate.md\n" +
      "issues/02-gate.md: warning missing-created: no Created date\n" +
      "check: 0 errors, 1 warning\n",
    stderr: "",
    code: 0,
  });
  const json = await pocket(["check", "--fix", "--json"], { cwd: root });
  assert.deepEqual((JSON.parse(json.stdout) as { changed: unknown }).changed, []);
});

void test("list, show and frontier warn once per legacy shape, naming file, line and what was read", async (t) => {
  const root = tree(t, {
    "issues/01-old.md":
      "# Old\n\nStatus: needs-triage\nBlocked by: None\nCreated: 2026-12-01\n\nBody.\n",
  });
  const warnings =
    "warning: issues/01-old.md: legacy: line 3: Status: needs-triage read as open, Role: needs-triage\n" +
    "warning: issues/01-old.md: legacy: line 4: Blocked by: None read as none\n";
  for (const argv of [["list"], ["show", "1"], ["frontier"]]) {
    const result = await pocket(argv, { cwd: root });
    assert.equal(result.stderr, warnings, argv.join(" "));
    assert.equal(result.code, 0);
  }
  const shown = JSON.parse((await pocket(["show", "1", "--json"], { cwd: root })).stdout) as {
    warnings: string[];
  };
  assert.equal(shown.warnings.length, 2);
});
