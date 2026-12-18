import { dirname, relative, resolve, sep } from "node:path";
import { currentEffort, type Env } from "./effort.ts";
import { EXIT, PocketError } from "./errors.ts";
import { FILENAME, readEffort, type TicketFile } from "./ticket.ts";

export interface Found {
  effort: string;
  tickets: TicketFile[];
  ticket: TicketFile;
}

/**
 * Resolve a ticket reference: a number (`10`, `010`) in the current effort,
 * or a path to a ticket file, whose effort is the one holding it unless -e says.
 */
export function findTicket(
  ref: string,
  cwd: string,
  effortFlag: string | undefined,
  verb: string,
  env: Env = {},
): Found {
  const what = `${verb} ${ref}`;
  const refuse = (why: string, tryCommand = "pocket list"): PocketError =>
    new PocketError(what, why, tryCommand, EXIT.refused);
  if (/^\d+$/.test(ref)) {
    const effort = currentEffort(cwd, effortFlag, verb, env);
    const tickets = readEffort(effort);
    const matches = tickets.filter((t) => t.number === Number(ref));
    const [first] = matches;
    if (first === undefined) throw refuse("no such ticket in this effort");
    if (matches.length > 1) {
      throw refuse(
        `ambiguous: ${matches.map((t) => t.file).join(", ")}`,
        `pocket ${verb} ${first.file}`,
      );
    }
    return { effort, tickets, ticket: first };
  }
  const path = resolve(cwd, ref);
  const effort = currentEffort(
    effortFlag === undefined ? dirname(path) : cwd,
    effortFlag,
    verb,
    env,
  );
  const file = relative(effort, path).split(sep).join("/");
  const name = file.startsWith("issues/") ? file.slice("issues/".length) : "";
  if (name.includes("/") || !FILENAME.test(name)) {
    throw refuse("not a ticket: expected <N> or issues/<N>-<slug>.md");
  }
  const tickets = readEffort(effort);
  const ticket = tickets.find((t) => t.file === file);
  if (ticket === undefined) throw refuse("no such ticket file");
  return { effort, tickets, ticket };
}
