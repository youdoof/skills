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
  {
    name: "a `# NN — ` title prefix is dropped",
    file: "issues/05-gate.md",
    input: "# 05 — Gate\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Gate", state: "frontier", kind: null, blockedBy: [] },
    codes: ["numbered-title"],
    fixed: "# Gate\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "a `# NN. ` title prefix is dropped",
    file: "issues/06-path.md",
    input: "# 06. Path\n\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Path", state: "frontier", kind: null, blockedBy: [] },
    codes: ["numbered-title"],
    fixed: "# Path\n\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "a `Labels:` line is ignored and dropped",
    file: "issues/07-shed.md",
    input:
      "# Shed\n\nLabels: wayfinder:task\nType: task\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Shed", state: "frontier", kind: "task", blockedBy: [] },
    codes: ["labels-line"],
    fixed: "# Shed\n\nType: task\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "an `(AFK)` Type suffix is dropped",
    file: "issues/08-lawn.md",
    input:
      "# Lawn\n\nType: task (AFK)\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Lawn", state: "frontier", kind: "task", blockedBy: [] },
    codes: ["type-suffix"],
    fixed: "# Lawn\n\nType: task\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "an `(HITL)` Type suffix is dropped",
    file: "issues/09-pond.md",
    input:
      "# Pond\n\nType: grilling (HITL)\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Pond", state: "frontier", kind: "grilling", blockedBy: [] },
    codes: ["type-suffix"],
    fixed:
      "# Pond\n\nType: grilling\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "header keys out of the fixed order are reordered",
    file: "issues/10-well.md",
    input: "# Well\n\nType: task\nBlocked by: 01\nStatus: open\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Well", state: "blocked", kind: "task", blockedBy: [1] },
    codes: ["bad-key-order"],
    fixed: "# Well\n\nType: task\nStatus: open\nBlocked by: 01\nCreated: 2026-12-01\n\nBody.\n",
    context: BLOCKERS,
  },
  {
    name: "upstream `Status: claimed` becomes an open ticket with `Claim: unknown`",
    file: "issues/11-gate.md",
    input: "# Gate\n\nStatus: claimed\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Gate", state: "claimed", kind: null, blockedBy: [] },
    codes: ["legacy-status"],
    fixed:
      "# Gate\n\nStatus: open\nBlocked by: none\nClaim: unknown\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "an upstream triage value in Status becomes the Role",
    file: "issues/12-arch.md",
    input: "# Arch\n\nStatus: needs-triage\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Arch", state: "triage", kind: "needs-triage", blockedBy: [] },
    codes: ["legacy-status"],
    fixed:
      "# Arch\n\nRole: needs-triage\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "a triage value with a trailing `.` becomes the Role",
    file: "issues/13-door.md",
    input: "# Door\n\nStatus: ready-for-human.\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
    fields: { title: "Door", state: "frontier", kind: "ready-for-human", blockedBy: [] },
    codes: ["legacy-status"],
    fixed:
      "# Door\n\nRole: ready-for-human\nStatus: open\nBlocked by: none\nCreated: 2026-12-01\n\nBody.\n",
  },
  {
    name: "a trailing `.` after a closing reason is stripped",
    file: "issues/14-wall.md",
    input:
      "# Wall\n\nStatus: resolved.\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-10\n\n## Answer\n\nDone.\n",
    fields: { title: "Wall", state: "resolved", kind: null, blockedBy: [] },
    codes: ["legacy-status"],
    fixed:
      "# Wall\n\nStatus: resolved\nBlocked by: none\nCreated: 2026-12-01\nClosed: 2026-12-10\n\n## Answer\n\nDone.\n",
  },
];
