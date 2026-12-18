import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** Spawned smoke tests: only what the real entry file can show. */
const ENTRY = fileURLToPath(new URL("../../skills/pocket/scripts/pocket", import.meta.url));

function spawnEntry(args: readonly string[], nodeArgs: readonly string[] = []) {
  const result = spawnSync(process.execPath, [...nodeArgs, ENTRY, ...args], {
    encoding: "utf8",
    cwd: tmpdir(),
  });
  return { stdout: result.stdout, stderr: result.stderr, code: result.status };
}

/** A --require preload that makes the entry see a different Node version. */
function pretendNode(version: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), "pocket-smoke-"));
  const preload = join(dir, "pretend-node.cjs");
  writeFileSync(
    preload,
    `Object.defineProperty(process.versions, "node", { value: ${JSON.stringify(version)} });\n`,
  );
  return ["--require", preload];
}

void test("the entry file starts with a node shebang and is executable", () => {
  assert.equal(readFileSync(ENTRY, "utf8").split("\n")[0], "#!/usr/bin/env node");
  assert.notEqual(statSync(ENTRY).mode & 0o111, 0);
  const result = spawnSync(ENTRY, ["help"], { encoding: "utf8", cwd: tmpdir() });
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^pocket: local-markdown ticket tracker/);
});

for (const version of ["20.19.0", "22.17.1", "18.0.0"]) {
  void test(`the entry file refuses Node ${version} with a clear message`, () => {
    assert.deepEqual(spawnEntry(["help"], pretendNode(version)), {
      stdout: "",
      stderr: `pocket needs Node >= 22.18 (found ${version})\n`,
      code: 1,
    });
  });
}

void test("the entry file accepts Node 22.18.0", () => {
  const result = spawnEntry(["help"], pretendNode("22.18.0"));
  assert.equal(result.code, 0);
  assert.equal(result.stderr, "");
});

void test("success exits 0 with output on stdout only", () => {
  const result = spawnEntry(["help"]);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /^pocket: local-markdown ticket tracker/);
  assert.equal(result.stderr, "");
});

void test("a usage error exits 2 with the error on stderr only", () => {
  assert.deepEqual(spawnEntry(["frobnicate"]), {
    stdout: "",
    stderr: "pocket: frobnicate: unknown command\ntry: pocket help\n",
    code: 2,
  });
});

void test("--json puts the envelope on stdout and the error on stderr", () => {
  const result = spawnEntry(["frobnicate", "--json"]);
  assert.equal(result.code, 2);
  assert.equal(result.stderr, "pocket: frobnicate: unknown command\ntry: pocket help\n");
  assert.equal((JSON.parse(result.stdout) as { ok: boolean }).ok, false);
});
