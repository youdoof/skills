import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FINDINGS, type Code, type Finding } from "../../skills/pocket/scripts/check.ts";
import { tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";
import { BLOCKERS, rows, type Fields } from "./legacy-rows.ts";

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

void test("BLOCKERS fixture is canonical", async (t) => {
  const root = tree(t, BLOCKERS);
  assert.equal((await pocket(["check"], { cwd: root })).stdout, "check: no findings\n");
});
