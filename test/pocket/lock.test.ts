import assert from "node:assert/strict";
import { existsSync, readFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { acquireLock, LOCK_FILE, type LockDeps } from "../../skills/pocket/scripts/lock.ts";
import { tree } from "./fixtures.ts";

const T0 = Date.parse("2026-12-18T12:00:00Z");

/** A fake world: a clock that sleep advances, a set of live pids, a hostname. */
function world(live: readonly number[], start = T0): LockDeps & { slept: () => number } {
  let now = start;
  let slept = 0;
  return {
    now: () => now,
    sleep: (ms) => {
      now += ms;
      slept += ms;
      return Promise.resolve();
    },
    pid: 100,
    host: "here",
    isAlive: (pid) => live.includes(pid),
    slept: () => slept,
  };
}

function lockText(pid: number, host: string, ageMs: number): string {
  return JSON.stringify({ pid, host, time: new Date(T0 - ageMs).toISOString() });
}

interface Row {
  name: string;
  /** Existing lock file content, or undefined for none. */
  existing: string | undefined;
  live: number[];
  acquired: boolean;
  /** For busy rows: the holder reported. */
  holder?: { pid: number; host: string };
}

const rows: Row[] = [
  { name: "no lock: acquired at once", existing: undefined, live: [], acquired: true },
  {
    name: "fresh lock, live pid on this host: busy",
    existing: lockText(200, "here", 1_000),
    live: [200],
    acquired: false,
    holder: { pid: 200, host: "here" },
  },
  {
    name: "fresh lock, dead pid on this host: recovered",
    existing: lockText(200, "here", 1_000),
    live: [],
    acquired: true,
  },
  {
    name: "fresh lock on another host, pid unknown here: busy (age only across hosts)",
    existing: lockText(200, "there", 1_000),
    live: [],
    acquired: false,
    holder: { pid: 200, host: "there" },
  },
  {
    name: "lock 10 s old on another host: recovered",
    existing: lockText(200, "there", 10_000),
    live: [],
    acquired: true,
  },
  {
    name: "lock 10 s old, live pid on this host: recovered",
    existing: lockText(200, "here", 10_000),
    live: [200],
    acquired: true,
  },
  {
    name: "lock 7 s old, live pid on this host: busy after about 2 s of retries",
    existing: lockText(200, "here", 7_000),
    live: [200],
    acquired: false,
    holder: { pid: 200, host: "here" },
  },
];

for (const row of rows) {
  void test(`lock: ${row.name}`, async (t) => {
    const files: Record<string, string> = { "issues/.keep": "" };
    if (row.existing !== undefined) files[LOCK_FILE] = row.existing;
    const effort = tree(t, files);
    const deps = world(row.live);
    const outcome = await acquireLock(effort, deps);
    assert.equal(outcome.acquired, row.acquired);
    if (outcome.acquired) {
      assert.deepEqual(JSON.parse(readFileSync(join(effort, LOCK_FILE), "utf8")), {
        pid: 100,
        host: "here",
        time: new Date(deps.now()).toISOString(),
      });
      outcome.release();
      assert.equal(existsSync(join(effort, LOCK_FILE)), false);
    } else {
      assert.equal(outcome.holder?.pid, row.holder?.pid);
      assert.equal(outcome.holder?.host, row.holder?.host);
      assert.ok(deps.slept() >= 2_000 && deps.slept() < 2_100, `slept ${String(deps.slept())}`);
      assert.equal(readFileSync(join(effort, LOCK_FILE), "utf8"), row.existing);
    }
  });
}

void test("lock: a torn (empty) lock is busy while fresh by mtime and recovered once old", async (t) => {
  const effort = tree(t, { [LOCK_FILE]: "" });
  const fresh = await acquireLock(effort, world([], Date.now()));
  assert.deepEqual(fresh, { acquired: false, holder: undefined });
  const old = new Date(Date.now() - 11_000);
  utimesSync(join(effort, LOCK_FILE), old, old);
  const recovered = await acquireLock(effort, world([], Date.now()));
  assert.equal(recovered.acquired, true);
});

void test("lock: a busy lock released while retrying is acquired", async (t) => {
  const effort = tree(t, { [LOCK_FILE]: lockText(200, "here", 0) });
  const live = [200];
  const deps = world(live);
  const sleep = deps.sleep;
  deps.sleep = (ms) => {
    live.pop();
    return sleep(ms);
  };
  const outcome = await acquireLock(effort, deps);
  assert.equal(outcome.acquired, true);
});
