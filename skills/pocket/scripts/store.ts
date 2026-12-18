import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { EXIT, PocketError } from "./errors.ts";
import { invalidMap, MAP_FILE } from "./map-index.ts";
import { acquireLock, realLockDeps, type LockDeps } from "./lock.ts";
import { readEffort, type Ticket, type TicketFile } from "./ticket.ts";
import { invalidTicket, writeTicket } from "./writer.ts";

/** One entry of a write's receipt and of `--json` `changed`. */
export interface Changed {
  /** Path relative to the effort, e.g. `issues/07-slug.md`. */
  file: string;
  /** What happened to it, e.g. `claimed`. */
  action: string;
}

/**
 * A planned change: a ticket (written canonically by the writer) or a raw
 * text file such as `map.md`, each with the action reported for it.
 */
export type Change =
  | { kind: "ticket"; ticket: Ticket; action: string }
  | { kind: "text"; file: string; text: string; action: string };

/** What a plan returns: the changes to write and a command-specific result. */
export interface Plan<T> {
  changes: Change[];
  result: T;
}

export interface WriteOutcome<T> {
  changed: Changed[];
  result: T;
}

/** The effort as a plan sees it, read under the lock. */
export interface EffortSnapshot {
  effort: string;
  tickets: TicketFile[];
}

/**
 * The one write path. Takes the effort lock, re-reads the effort, asks
 * `plan` what to change (a plan refuses by throwing a PocketError), validates
 * every planned file, then writes each through a temp file and rename. A
 * refusal or invalid plan leaves the tree untouched. Reads take no lock.
 */
export async function writeEffort<T>(
  effort: string,
  what: string,
  plan: (snapshot: EffortSnapshot) => Plan<T>,
  deps: LockDeps = realLockDeps(),
): Promise<WriteOutcome<T>> {
  const lock = await acquireLock(effort, deps);
  if (!lock.acquired) {
    const by =
      lock.holder === undefined
        ? "an unreadable lock"
        : `pid ${String(lock.holder.pid)} on ${lock.holder.host}`;
    throw new PocketError(
      what,
      `effort lock busy (held by ${by})`,
      `retry shortly: pocket ${what}`,
      EXIT.lockBusy,
    );
  }
  try {
    const { changes, result } = plan({ effort, tickets: readEffort(effort) });
    const files = changes.map((change) => {
      if (change.kind === "text") {
        const why = change.file === MAP_FILE ? invalidMap(change.text) : undefined;
        if (why !== undefined) {
          throw new PocketError(
            what,
            `refusing to write ${change.file}: ${why}`,
            "pocket check",
            EXIT.refused,
          );
        }
        return { file: change.file, text: change.text };
      }
      const why = invalidTicket(change.ticket);
      if (why !== undefined) {
        throw new PocketError(
          what,
          `refusing to write ${change.ticket.file}: ${why}`,
          "pocket check",
          EXIT.refused,
        );
      }
      return { file: change.ticket.file, text: writeTicket(change.ticket) };
    });
    commit(effort, files, deps.pid);
    return { changed: changes.map(changedEntry), result };
  } finally {
    lock.release();
  }
}

function changedEntry(change: Change): Changed {
  const file = change.kind === "ticket" ? change.ticket.file : change.file;
  return { file, action: change.action };
}

/** Write every file to a temp sibling first, then rename them all into place. */
function commit(effort: string, files: readonly { file: string; text: string }[], pid: number) {
  const staged: { temp: string; target: string }[] = [];
  try {
    for (const { file, text } of files) {
      const target = join(effort, file);
      const temp = join(dirname(target), `.${basename(target)}.${String(pid)}.tmp`);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(temp, text);
      staged.push({ temp, target });
    }
  } catch (error) {
    for (const { temp } of staged) unlinkSync(temp);
    throw error;
  }
  for (const { temp, target } of staged) renameSync(temp, target);
}
