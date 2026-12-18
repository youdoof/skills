import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, PocketError } from "./errors.ts";
import { claimedByOther, holds, type Holder } from "./holder.ts";
import { appendIndexLine, MAP_FILE, type MapSection } from "./map-index.ts";
import { ticketNumber } from "./output.ts";
import type { Change } from "./store.ts";
import type { Status, Ticket } from "./ticket.ts";

/**
 * `rest` with `## Answer` holding `answer`: before an existing `## Comments`
 * section, else at the end of the body. Everything else is kept verbatim.
 */
export function addAnswer(rest: string, answer: string): string {
  const lines = rest.split("\n");
  const comments = lines.findIndex((line) => line.trimEnd() === "## Comments");
  const at = comments === -1 ? lines.length : comments;
  const before = lines.slice(0, at).join("\n").replace(/\s+$/, "");
  const after = lines.slice(at).join("\n");
  const block = `## Answer\n\n${answer}\n`;
  return `${before === "" ? "\n" : `${before}\n\n`}${block}${after === "" ? "" : `\n${after}`}`;
}

/** Who is closing a ticket, and how to retry: `again` is the command line to repeat. */
export interface Closer {
  holder: Holder;
  takeOver: boolean;
  now: Date;
  what: string;
  again: string;
}

/**
 * The checks resolve and close share, under the lock: the ticket is open, the
 * claim is the closer's own (or none, or `--take-over`), and the body has no
 * `## Answer` yet.
 */
export function checkClosable(ticket: Ticket, closer: Closer): void {
  const { holder, takeOver, now, what, again } = closer;
  if (ticket.status !== "open") {
    throw new PocketError(
      what,
      `ticket is ${ticket.status}`,
      `pocket reopen ${ticketNumber(ticket.number)}`,
      EXIT.refused,
    );
  }
  if (ticket.claim !== undefined && !holds(holder, ticket.claim) && !takeOver) {
    throw claimedByOther(ticket.claim, now, what, `${again} --take-over`);
  }
  if (/^## Answer\s*$/m.test(ticket.rest)) {
    throw new PocketError(
      what,
      `${ticket.file} already has ## Answer`,
      `rename or remove it by hand, then: ${again}`,
      EXIT.refused,
    );
  }
}

/** The closed ticket as a change: Status and Closed set, Claim and Role cleared, `## Answer` added. */
export function closedTicket(
  ticket: Ticket,
  closing: { status: Exclude<Status, "open">; closed: string; answer: string; action: string },
  targets: Partial<Pick<Ticket, "supersededBy" | "movedTo">> = {},
): Change {
  return {
    kind: "ticket",
    ticket: {
      ...ticket,
      ...targets,
      status: closing.status,
      closed: closing.closed,
      claim: undefined,
      role: undefined,
      rest: addAnswer(ticket.rest, closing.answer),
    },
    action: closing.action,
  };
}

/**
 * The map with `line` appended under `## <section>`, as a change, or a
 * refusal naming the `noun` that would be dropped when the heading is not
 * there exactly once.
 */
export function mapLineChange(
  effort: string,
  section: MapSection,
  line: string,
  noun: string,
  action: string,
  closer: Pick<Closer, "what" | "again">,
): Change {
  const map = appendIndexLine(readFileSync(join(effort, MAP_FILE), "utf8"), section, line);
  if ("why" in map) {
    throw new PocketError(
      closer.what,
      `${MAP_FILE}: ${map.why}; the ${noun} line would be dropped`,
      `add one "## ${section}" heading to ${MAP_FILE}, then: ${closer.again}`,
      EXIT.refused,
    );
  }
  return { kind: "text", file: MAP_FILE, text: map.text, action };
}
