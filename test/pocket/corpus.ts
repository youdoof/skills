// Local-only corpus run: `npm run corpus -- <root>...`. Runs the real pocket
// entry's `check --json` (never --fix) in every effort under each root and
// asserts each run exits 0 or 1 with JSON on stdout and no stack trace.
// It prints counts by finding code only, never names, paths or messages, so
// its output is safe to paste. Not part of verify or CI.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { discoverEfforts } from "../../skills/pocket/scripts/root.ts";

const POCKET = fileURLToPath(new URL("../../skills/pocket/scripts/pocket", import.meta.url));

const roots = process.argv.slice(2);
if (roots.length === 0 || !roots.every((root) => existsSync(root))) {
  process.stderr.write("usage: npm run corpus -- <tracker root>...\n");
  process.exit(2);
}
const efforts = roots.flatMap((root) => discoverEfforts(resolve(root)));
const counts = new Map<string, number>();
let failures = 0;

for (const [index, { dir }] of efforts.entries()) {
  const run = spawnSync(process.execPath, [POCKET, "check", "--json"], {
    cwd: dir,
    encoding: "utf8",
    env: { PATH: process.env["PATH"] ?? "" },
  });
  const label = `effort #${String(index + 1)}`;
  const stack = /\n\s+at /.test(run.stderr) || /\n\s+at /.test(run.stdout);
  let findings: { code: string }[] | undefined;
  try {
    findings = (JSON.parse(run.stdout) as { findings?: { code: string }[] }).findings;
  } catch {
    findings = undefined;
  }
  if ((run.status !== 0 && run.status !== 1) || stack || findings === undefined) {
    failures += 1;
    const status = run.status === null ? "none" : String(run.status);
    process.stdout.write(
      `FAIL ${label}: exit ${status}${stack ? ", stack trace" : ""}${findings === undefined ? ", no JSON" : ""}\n`,
    );
    continue;
  }
  for (const { code } of findings) counts.set(code, (counts.get(code) ?? 0) + 1);
}

process.stdout.write(`efforts: ${String(efforts.length)}\n`);
for (const [code, count] of [...counts].sort(([a], [b]) => a.localeCompare(b))) {
  process.stdout.write(`${code}: ${String(count)}\n`);
}
process.stdout.write(failures === 0 ? "corpus: ok\n" : `corpus: ${String(failures)} failed\n`);
process.exit(failures === 0 ? 0 : 1);
