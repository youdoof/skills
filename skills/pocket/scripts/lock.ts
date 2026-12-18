import { closeSync, existsSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";

/** The one lock file per effort. Lives in the effort, never the skill folder. */
export const LOCK_FILE = ".pocket.lock";

/** A lock older than this is stale whatever its pid. */
export const STALE_MS = 10_000;
/** How long a busy lock is retried before giving up. */
export const RETRY_MS = 2_000;

/** Everything the lock needs from the world, injected so it can be tested. */
export interface LockDeps {
  /** Milliseconds since the epoch. */
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  pid: number;
  host: string;
  /** Whether a pid is alive on this host. */
  isAlive: (pid: number) => boolean;
}

/** What a lock file holds. */
export interface LockHolder {
  pid: number;
  host: string;
  /** ISO timestamp the lock was taken. */
  time: string;
}

export type LockOutcome =
  | { acquired: true; release: () => void }
  | { acquired: false; holder: LockHolder | undefined };

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function realLockDeps(): LockDeps {
  return {
    now: () => Date.now(),
    sleep: (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      }),
    pid: process.pid,
    host: hostname(),
    isAlive: pidAlive,
  };
}

function code(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** Create `path` exclusively with `content`; false if it already exists. */
function createExclusive(path: string, content: string): boolean {
  let fd: number;
  try {
    fd = openSync(path, "wx");
  } catch (error) {
    if (code(error) === "EEXIST") return false;
    throw error;
  }
  try {
    writeSync(fd, content);
  } finally {
    closeSync(fd);
  }
  return true;
}

function parseHolder(text: string): LockHolder | undefined {
  try {
    const value = JSON.parse(text) as Partial<LockHolder>;
    if (
      typeof value.pid === "number" &&
      typeof value.host === "string" &&
      typeof value.time === "string" &&
      !Number.isNaN(Date.parse(value.time))
    ) {
      return { pid: value.pid, host: value.host, time: value.time };
    }
  } catch {
    // An empty or torn lock file: judged by its mtime below.
  }
  return undefined;
}

interface Seen {
  text: string;
  holder: LockHolder | undefined;
  stale: boolean;
}

/** Read the current lock, or undefined if it vanished. */
function inspect(path: string, deps: LockDeps): Seen | undefined {
  let text: string;
  let mtime: number;
  try {
    text = readFileSync(path, "utf8");
    mtime = statSync(path).mtimeMs;
  } catch (error) {
    if (code(error) === "ENOENT") return undefined;
    throw error;
  }
  const holder = parseHolder(text);
  const since = holder === undefined ? mtime : Date.parse(holder.time);
  const old = deps.now() - since >= STALE_MS;
  const dead = holder !== undefined && holder.host === deps.host && !deps.isAlive(holder.pid);
  return { text, holder, stale: old || dead };
}

/**
 * Remove a stale lock, but only if it still holds what was judged stale. A
 * short-lived breaker file serialises breakers, so two sessions can't both
 * clear the old lock and then one clear the other's fresh lock.
 */
function breakStale(path: string, seen: Seen, deps: LockDeps): void {
  const breaker = `${path}.break`;
  if (!createExclusive(breaker, String(deps.pid))) {
    try {
      if (deps.now() - statSync(breaker).mtimeMs >= STALE_MS) unlinkSync(breaker);
    } catch (error) {
      if (code(error) !== "ENOENT") throw error;
    }
    return;
  }
  try {
    const again = inspect(path, deps);
    if (again?.stale === true && again.text === seen.text) {
      try {
        unlinkSync(path);
      } catch (error) {
        if (code(error) !== "ENOENT") throw error;
      }
    }
  } finally {
    unlinkSync(breaker);
  }
}

/**
 * Take the effort lock: `O_CREAT|O_EXCL` on one file holding
 * `{pid, host, time}`. A stale lock (about 10 s old, or a dead pid on this
 * host; age only across hosts) is recovered; a busy one is retried for about
 * 2 s, then reported with its holder.
 */
export async function acquireLock(effort: string, deps: LockDeps): Promise<LockOutcome> {
  const path = join(effort, LOCK_FILE);
  const mine: LockHolder = {
    pid: deps.pid,
    host: deps.host,
    time: new Date(deps.now()).toISOString(),
  };
  const deadline = deps.now() + RETRY_MS;
  let lastHolder: LockHolder | undefined;
  for (let attempt = 0; ; attempt += 1) {
    mine.time = new Date(deps.now()).toISOString();
    if (createExclusive(path, JSON.stringify(mine))) {
      let released = false;
      return {
        acquired: true,
        release: () => {
          if (released) return;
          released = true;
          try {
            unlinkSync(path);
          } catch (error) {
            if (code(error) !== "ENOENT") throw error;
          }
        },
      };
    }
    const seen = inspect(path, deps);
    if (seen === undefined) continue;
    lastHolder = seen.holder;
    if (seen.stale) {
      breakStale(path, seen, deps);
      if (!existsSync(path)) continue;
    }
    if (deps.now() >= deadline) return { acquired: false, holder: lastHolder };
    await deps.sleep(10 + ((attempt * 7) % 30));
  }
}
