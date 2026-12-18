import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LOCK_FILE } from "../../skills/pocket/scripts/lock.ts";
import { ticket, tree, treeDigest } from "./fixtures.ts";
import { pocket } from "./harness.ts";

/** Spawned tests of the write path: real processes, real lock, real clock. */
const ENTRY = fileURLToPath(new URL("../../skills/pocket/scripts/pocket", import.meta.url));

interface Spawned {
  stdout: string;
  stderr: string;
  code: number | null;
}

/**
 * A preload that pauses 40 ms after every ticket-file read, so concurrent
 * read-check-write windows overlap: without the lock, every claim wins.
 */
function slowReads(): string[] {
  const dir = mkdtempSync(join(tmpdir(), "pocket-race-"));
  const preload = join(dir, "slow-reads.mjs");
  writeFileSync(
    preload,
    [
      'import { createRequire, syncBuiltinESMExports } from "node:module";',
      'const fs = createRequire(import.meta.url)("node:fs");',
      "const original = fs.readFileSync;",
      "const pause = new Int32Array(new SharedArrayBuffer(4));",
      "fs.readFileSync = (path, ...rest) => {",
      "  const result = original(path, ...rest);",
      '  if (String(path).endsWith(".md")) Atomics.wait(pause, 0, 0, 40);',
      "  return result;",
      "};",
      "syncBuiltinESMExports();",
      "",
    ].join("\n"),
  );
  return ["--import", pathToFileURL(preload).href];
}

function spawnEntry(args: readonly string[], nodeArgs: readonly string[] = []): Promise<Spawned> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...nodeArgs, ENTRY, ...args], {
      env: { ...process.env, CLAUDE_CODE_SESSION_ID: "" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ stdout, stderr, code });
    });
  });
}

void test("8 concurrent claims of one ticket: exactly one wins, seven are refused, the file is valid", async (t) => {
  const root = tree(t, { "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }) });
  const sessions = Array.from({ length: 8 }, (_, i) => `racer-${String(i)}`);
  const preload = slowReads();
  const results = await Promise.all(
    sessions.map((s) => spawnEntry(["-e", root, "claim", "01", "--as", s], preload)),
  );
  const winners = results.filter((r) => r.code === 0);
  const losers = results.filter((r) => r.code !== 0);
  assert.equal(winners.length, 1, JSON.stringify(results));
  assert.equal(losers.length, 7);
  for (const loser of losers) {
    assert.equal(loser.code, 1, loser.stderr);
    assert.match(loser.stderr, /^pocket: claim 01: claimed by .+ \[racer-\d\] 0m ago\n/);
  }
  const checked = await pocket(["check"], { cwd: root });
  assert.deepEqual(checked, { stdout: "check: no findings\n", stderr: "", code: 0 });
  const shown = JSON.parse((await pocket(["show", "1", "--json"], { cwd: root })).stdout) as {
    state: string;
    claim: { session: string } | null;
  };
  const winner = sessions.find((s) => winners[0]?.stdout.includes(`[${s}]`));
  assert.equal(shown.state, "claimed");
  assert.equal(shown.claim?.session, winner);
  assert.equal(existsSync(join(root, LOCK_FILE)), false);
});

void test("a busy lock is retried for about 2 s, then exits 3 naming the holder; nothing changes", async (t) => {
  const lock = JSON.stringify({
    pid: process.pid,
    host: hostname(),
    time: new Date().toISOString(),
  });
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }),
    [LOCK_FILE]: lock,
  });
  const before = treeDigest(root);
  const started = Date.now();
  const result = await spawnEntry(["-e", root, "claim", "01", "--as", "bot-7"]);
  const took = Date.now() - started;
  assert.deepEqual(result, {
    stdout: "",
    stderr:
      `pocket: claim 01: effort lock busy (held by pid ${String(process.pid)} on ${hostname()})\n` +
      "try: retry shortly: pocket claim 01\n",
    code: 3,
  });
  assert.ok(took >= 2_000, `gave up after ${String(took)} ms`);
  assert.equal(treeDigest(root), before);
});

void test("a stale lock is recovered and the claim lands", async (t) => {
  const old = new Date(Date.now() - 60_000).toISOString();
  const root = tree(t, {
    "issues/01-dig-beds.md": ticket({ title: "Dig the beds" }),
    [LOCK_FILE]: JSON.stringify({ pid: 1, host: "elsewhere.invalid", time: old }),
  });
  const result = await spawnEntry(["-e", root, "claim", "01", "--as", "bot-7"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /^claimed 01 \(.+ \[bot-7\]\)\n$/);
  assert.equal(existsSync(join(root, LOCK_FILE)), false);
});

void test("two concurrent resolves on different tickets both land their map line", async (t) => {
  const root = tree(t, {
    "map.md": "# Garden\n\n## Decisions so far\n\n## Out of scope\n",
    "issues/01-soil.md": ticket({ title: "Which soil?", type: "grilling" }),
    "issues/02-seeds.md": ticket({ title: "Which seeds?", type: "research" }),
  });
  const preload = slowReads();
  const answers = { "01": "loam", "02": "heirloom" };
  const results = await Promise.all(
    Object.entries(answers).map(([n, gist]) => {
      const answer = join(root, `answer-${n}.txt`);
      writeFileSync(answer, `${gist}.\n`);
      return spawnEntry(
        ["-e", root, "resolve", n, "--gist", gist, "--answer-file", answer, "--as", `racer-${n}`],
        preload,
      );
    }),
  );
  for (const [index, result] of results.entries()) {
    const n = index === 0 ? "01" : "02";
    assert.deepEqual(result, { stdout: `resolved ${n}; map: +1 decision\n`, stderr: "", code: 0 });
  }
  const map = readFileSync(join(root, "map.md"), "utf8");
  const lines = map
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .sort();
  assert.deepEqual(lines, [
    "- [Which seeds?](issues/02-seeds.md): heirloom",
    "- [Which soil?](issues/01-soil.md): loam",
  ]);
  assert.match(map, /^# Garden\n\n## Decisions so far\n\n- .+\n- .+\n\n## Out of scope\n$/);
  assert.equal(existsSync(join(root, LOCK_FILE)), false);
});
