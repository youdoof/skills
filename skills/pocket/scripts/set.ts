import { findTicket } from "./address.ts";
import { target as lockedTicket } from "./claim.ts";
import type { Command } from "./command.ts";
import { EXIT, PocketError, usageError } from "./errors.ts";
import { checkBlockers, numberList, roleValue, stringFlag, typeValue } from "./fields.ts";
import { ticketNumber } from "./output.ts";
import { writeEffort } from "./store.ts";
import type { Ticket } from "./ticket.ts";

const USAGE = `usage: pocket set <N> [--type T|none] [--role R|none] [--blocked-by 1,4|none]
                  [--add-blocker 1,4] [--remove-blocker 1,4] [-e <effort>] [--json]

Relabel ticket <N> or edit its blockers through a validated header write.
A ticket has a Type or a Role, never both: clear one with none to set the
other. Blockers must be tickets of the effort. Titles and bodies stay hand
edits. Prints "updated <N> (<changed header lines>)", or "unchanged <N>".
`;

const HELP = "pocket set --help";

function blockerLine(blockers: readonly number[]): string {
  return blockers.length === 0 ? "none" : blockers.map(ticketNumber).join(", ");
}

/** The header lines that differ between two versions of a ticket. */
function differences(before: Ticket, after: Ticket): string[] {
  const lines: string[] = [];
  if (before.type !== after.type) lines.push(`Type: ${after.type ?? "none"}`);
  if (before.role !== after.role) lines.push(`Role: ${after.role ?? "none"}`);
  const was = blockerLine(before.blockedBy);
  const now = blockerLine(after.blockedBy);
  if (was !== now) lines.push(`Blocked by: ${now}`);
  return lines;
}

export const setCommand: Command = {
  name: "set",
  usage: USAGE,
  flags: [
    { name: "--type", takesValue: true },
    { name: "--role", takesValue: true },
    { name: "--blocked-by", takesValue: true },
    { name: "--add-blocker", takesValue: true },
    { name: "--remove-blocker", takesValue: true },
  ],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, flags, global, options }) => {
    const ref = positionals[0] ?? "";
    const what = `set ${ref}`;
    const type = typeValue(stringFlag(flags, "--type"), what, HELP, true);
    const role = roleValue(stringFlag(flags, "--role"), what, HELP, true);
    const list = (flag: string, allowNone: boolean): number[] | undefined =>
      numberList(stringFlag(flags, flag), flag, what, HELP, allowNone);
    const replace = list("--blocked-by", true);
    const add = list("--add-blocker", false) ?? [];
    const remove = list("--remove-blocker", false) ?? [];
    if (type === undefined && role === undefined && replace === undefined) {
      if (add.length === 0 && remove.length === 0) {
        throw usageError(what, "nothing to set", HELP);
      }
    }
    if (typeof type === "string" && typeof role === "string") {
      throw usageError(what, "Type and Role together", HELP);
    }
    if (replace !== undefined && (add.length > 0 || remove.length > 0)) {
      throw usageError(what, "--blocked-by replaces the list; don't combine it", HELP);
    }
    const both = add.filter((n) => remove.includes(n));
    if (both.length > 0) {
      throw usageError(what, `both added and removed: ${blockerLine(both)}`, HELP);
    }

    const found = findTicket(ref, options.cwd, global.effort, "set", options.env);
    const label = ticketNumber(found.ticket.number);
    const { changed, result } = await writeEffort(found.effort, what, ({ tickets }) => {
      const ticket = lockedTicket(tickets, found.ticket.file, what);
      const refuse = (why: string, tryCommand: string): PocketError =>
        new PocketError(what, why, tryCommand, EXIT.refused);
      const next: Ticket = {
        ...ticket,
        type: type === undefined ? ticket.type : (type ?? undefined),
        role: role === undefined ? ticket.role : (role ?? undefined),
      };
      if (next.type !== undefined && next.role !== undefined) {
        const clear = type === undefined ? "--type none" : "--role none";
        const keep = type === undefined ? `--role ${next.role}` : `--type ${next.type}`;
        throw refuse("Type and Role together", `pocket set ${label} ${clear} ${keep}`);
      }
      if (typeof role === "string" && ticket.status !== "open") {
        throw refuse(`Role on a ${ticket.status} ticket`, `pocket reopen ${label}`);
      }
      const warnings: string[] = [];
      for (const n of add) {
        if (ticket.blockedBy.includes(n)) {
          warnings.push(`${label} is already blocked by ${ticketNumber(n)}`);
        }
      }
      for (const n of remove) {
        if (!ticket.blockedBy.includes(n)) {
          warnings.push(`${ticketNumber(n)} does not block ${label}`);
        }
      }
      const introduced = replace ?? add;
      checkBlockers(
        introduced.filter((n) => !ticket.blockedBy.includes(n)),
        ticket.number,
        tickets,
        what,
      );
      const blockers = replace ?? [...ticket.blockedBy, ...add].filter((n) => !remove.includes(n));
      next.blockedBy = [...new Set(blockers)].sort((a, b) => a - b);
      const lines = differences(ticket, next);
      return {
        changes: lines.length === 0 ? [] : [{ kind: "ticket", ticket: next, action: "updated" }],
        result: { lines, warnings },
      };
    });
    const { lines, warnings } = result;
    return {
      text:
        lines.length === 0 ? `unchanged ${label}\n` : `updated ${label} (${lines.join(", ")})\n`,
      warnings,
      data: { ticket: found.ticket.number, updated: lines, changed },
    };
  },
};
