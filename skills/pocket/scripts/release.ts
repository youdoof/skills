import type { Command } from "./command.ts";
import { findTicket } from "./address.ts";
import { target } from "./claim.ts";
import { EXIT, PocketError } from "./errors.ts";
import { claimedSince, holderOf } from "./graph.ts";
import { ticketNumber } from "./output.ts";
import { claimJson, claimedByOther, holds, resolveHolder } from "./holder.ts";
import { writeEffort } from "./store.ts";

const USAGE = `usage: pocket release <N | issues/<N>-<slug>.md> [--take-over] [-e <effort>] [--as <name>] [--json]

Drop your claim on ticket <N>, handing it back to the frontier. Prints
"released <N>". Your Holder is found as for claim; only the session part
is compared. Another Holder's claim is refused with their name and the
claim's age. An unclaimed ticket is refused.

  --take-over   release another Holder's claim; the receipt names whose it was
`;

export const releaseCommand: Command = {
  name: "release",
  usage: USAGE,
  flags: [{ name: "--take-over", takesValue: false }],
  positionals: { min: 1, max: 1 },
  run: async ({ positionals, flags, global, options }) => {
    const ref = positionals[0] ?? "";
    const what = `release ${ref}`;
    const holder = resolveHolder(global, options, "release", `pocket release ${ref}`);
    const found = findTicket(ref, options.cwd, global.effort, "release", options.env);
    const label = ticketNumber(found.ticket.number);
    const { changed, result } = await writeEffort(found.effort, what, ({ tickets }) => {
      const ticket = target(tickets, found.ticket.file, what);
      const claim = ticket.claim;
      if (claim === undefined) {
        throw new PocketError(what, "ticket is not claimed", `pocket show ${label}`, EXIT.refused);
      }
      const theirs = !holds(holder, claim);
      if (theirs && !flags.has("--take-over")) {
        throw claimedByOther(claim, options.now, what, `pocket release ${ref} --take-over`);
      }
      return {
        changes: [{ kind: "ticket", ticket: { ...ticket, claim: undefined }, action: "released" }],
        result: { claim, theirs },
      };
    });
    const { claim, theirs } = result;
    const was = theirs ? ` (was ${holderOf(claim)}, ${claimedSince(claim, options.now)})` : "";
    return {
      text: `released ${label}${was}\n`,
      warnings: [],
      data: {
        ticket: found.ticket.number,
        released: claimJson(claim, options.now),
        tookOver: theirs,
        changed,
      },
    };
  },
};
