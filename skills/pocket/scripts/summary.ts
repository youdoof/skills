import { existsSync } from "node:fs";
import { join } from "node:path";
import { ticketStates } from "./graph.ts";
import { discoverEfforts } from "./root.ts";
import { CLOSING_REASONS, readEffort } from "./ticket.ts";

export interface EffortSummary {
  name: string;
  open: number;
  frontier: number;
  claimed: number;
  map: boolean;
  spec: boolean;
}

const CLOSED = new Set<string>(CLOSING_REASONS);

/** One summary per effort under the root; efforts with nothing open sort last. */
export function summarize(root: string): EffortSummary[] {
  const summaries = discoverEfforts(root).map(({ name, dir }) => {
    const states = ticketStates(readEffort(dir)).map((s) => s.state);
    return {
      name,
      open: states.filter((s) => !CLOSED.has(s)).length,
      frontier: states.filter((s) => s === "frontier").length,
      claimed: states.filter((s) => s === "claimed").length,
      map: existsSync(join(dir, "map.md")),
      spec: existsSync(join(dir, "spec.md")),
    };
  });
  const live = summaries.filter((s) => s.open > 0);
  const idle = summaries.filter((s) => s.open === 0);
  return [...live, ...idle];
}

/** Aligned lines: `name  open N  frontier N  claimed N  map|spec|map spec|-`. */
export function summaryLines(summaries: readonly EffortSummary[]): string[] {
  const width = Math.max(0, ...summaries.map((s) => s.name.length));
  const counts = (key: "open" | "frontier" | "claimed"): number =>
    Math.max(0, ...summaries.map((s) => String(s[key]).length));
  const pad = (s: EffortSummary, key: "open" | "frontier" | "claimed"): string =>
    `${key} ${String(s[key]).padEnd(counts(key))}`;
  return summaries.map((s) => {
    const docs = [s.map ? "map" : "", s.spec ? "spec" : ""].filter(Boolean).join(" ") || "-";
    return [s.name.padEnd(width), pad(s, "open"), pad(s, "frontier"), pad(s, "claimed"), docs].join(
      "  ",
    );
  });
}
