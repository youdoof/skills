import { ticket } from "./fixtures.ts";

/** What `list --json` reports for the legacy ticket once read. */
export interface Fields {
  title: string;
  state: string;
  kind: string | null;
  blockedBy: number[];
}

export interface Row {
  name: string;
  /** Path of the legacy ticket, relative to the effort. */
  file: string;
  input: string;
  fields: Fields;
  /** Finding codes check reports on the legacy ticket, in order; all fixable warnings. */
  codes: string[];
  /** The ticket's text after `check --fix`. */
  fixed: string;
  /** Other (canonical) tickets the effort needs, e.g. blockers. */
  context?: Record<string, string>;
}

export const BLOCKERS = {
  "issues/01-base.md": ticket({ title: "Base" }),
  "issues/04-frame.md": ticket({ title: "Frame" }),
};

/** One row per legacy shape the reader accepts with a warning. */
export const rows: Row[] = [
  {
    name: "a `# NN: ` title prefix is dropped",
    file: "issues/03-roof.md",
    input: "# 03: Roof\n\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Roof", state: "frontier", kind: null, blockedBy: [] },
    codes: ["numbered-title"],
    fixed: "# Roof\n\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
];
