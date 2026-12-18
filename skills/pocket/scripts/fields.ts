import { EXIT, PocketError, usageError } from "./errors.ts";
import { ticketNumber } from "./output.ts";
import { ROLES, TYPES, type Role, type TicketFile } from "./ticket.ts";

/**
 * Header values given on the command line by `new` and `set`, checked before
 * anything is read. A bad value is a usage error.
 */

function includes<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

/** A string flag's value, or undefined when absent. */
export function stringFlag(
  flags: ReadonlyMap<string, string | true>,
  name: string,
): string | undefined {
  const value = flags.get(name);
  return typeof value === "string" ? value : undefined;
}

/** `--type`: one of the Types, or `none` (allowed only when `clearable`). */
export function typeValue(
  value: string | undefined,
  what: string,
  help: string,
  clearable = false,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (clearable && value === "none") return null;
  if (!includes(TYPES, value)) {
    throw usageError(what, `unknown Type ${value} (${TYPES.join(", ")})`, help);
  }
  return value;
}

/** `--role`: one of the Roles, or `none` (allowed only when `clearable`). */
export function roleValue(
  value: string | undefined,
  what: string,
  help: string,
  clearable = false,
): Role | null | undefined {
  if (value === undefined) return undefined;
  if (clearable && value === "none") return null;
  if (!includes(ROLES, value)) {
    throw usageError(what, `unknown Role ${value} (${ROLES.join(", ")})`, help);
  }
  return value;
}

/** A blocker list: `1,4`, `01, 04`, or `none` when `allowNone`. */
export function numberList(
  value: string | undefined,
  flag: string,
  what: string,
  help: string,
  allowNone: boolean,
): number[] | undefined {
  if (value === undefined) return undefined;
  if (allowNone && value.trim() === "none") return [];
  const items = value.split(",").map((item) => item.trim());
  if (items.some((item) => !/^\d+$/.test(item))) {
    throw usageError(what, `${flag}: expected ticket numbers like 1,4`, help);
  }
  return [...new Set(items.map(Number))].sort((a, b) => a - b);
}

/** Refuse blockers that are not tickets of the effort, or the ticket itself. */
export function checkBlockers(
  blockers: readonly number[],
  self: number,
  tickets: readonly TicketFile[],
  what: string,
): void {
  if (blockers.includes(self)) {
    throw new PocketError(
      what,
      `ticket ${ticketNumber(self)} cannot block itself`,
      "pocket list",
      EXIT.refused,
    );
  }
  const unknown = blockers.filter((n) => !tickets.some((t) => t.number === n));
  if (unknown.length > 0) {
    throw new PocketError(
      what,
      `unknown blocker${unknown.length > 1 ? "s" : ""} ${unknown.map(ticketNumber).join(", ")}`,
      "pocket list",
      EXIT.refused,
    );
  }
}
