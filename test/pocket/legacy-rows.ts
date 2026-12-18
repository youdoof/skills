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
  /**
   * Finding codes check reports on the legacy ticket, in order: warnings,
   * the fixable ones gone after `check --fix` and the rest (missing-created) left.
   */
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

/** `# <title>`, a blank line, the given header lines, a blank line and a body. */
function file(title: string, ...header: string[]): string {
  return `# ${title}\n\n${header.join("\n")}\n\nBody.\n`;
}

const CREATED = "Created: 2026-12-01";

/** A row for a `Blocked by` value read as none. */
function none(name: string, number: string, header: string[]): Row {
  return {
    name,
    file: `issues/${number}-step.md`,
    input: file("Step", ...header),
    fields: { title: "Step", state: "frontier", kind: null, blockedBy: [] },
    codes: ["none-spelling"],
    fixed: file("Step", "Status: open", "Blocked by: none", CREATED),
  };
}

/** A row for a prose `Blocked by` list read as 01 and 04. */
function prose(name: string, number: string, value: string): Row {
  return {
    name,
    file: `issues/${number}-step.md`,
    input: file("Step", "Status: open", `Blocked by: ${value}`, CREATED),
    fields: { title: "Step", state: "blocked", kind: null, blockedBy: [1, 4] },
    codes: ["prose-blockers"],
    fixed: file("Step", "Status: open", "Blocked by: 01, 04", CREATED),
    context: BLOCKERS,
  };
}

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
  none("`None` is none", "20", ["Status: open", "Blocked by: None", CREATED]),
  none("`None.` is none", "21", ["Status: open", "Blocked by: None.", CREATED]),
  none("`None (…)` is none", "22", ["Status: open", "Blocked by: None (can start now)", CREATED]),
  none("`none (…)` is none", "23", ["Status: open", "Blocked by: none (nothing yet)", CREATED]),
  none("`None (…).` is none", "27", [
    "Status: open",
    "Blocked by: None (can start now, alone).",
    CREATED,
  ]),
  none("an em dash is none", "24", ["Status: open", "Blocked by: —", CREATED]),
  none("an empty value is none", "25", ["Status: open", "Blocked by:", CREATED]),
  none("a missing Blocked by line is none", "26", ["Status: open", CREATED]),
  prose("titles after each number", "30", "01 (the base), 04 (the frame, with posts)"),
  prose("dashes and semicolons", "31", "04 — the frame; 01 - the base"),
  prose("a title in brackets then a dash", "34", "01 (the base) — poured first, 04"),
  prose("commas without spaces", "32", "04,01"),
  prose("a trailing `.`", "33", "01 (the base), 04 (the frame)."),
  {
    name: "the to-tickets bold dialect, read when there is no header block",
    file: "issues/40-roof.md",
    input: [
      "# 40: Roof",
      "",
      "**What to build:** A roof.",
      "",
      "**Blocked by:** 01 (the base), 04 (the frame)",
      "",
      "**Status:** open",
      "",
    ].join("\n"),
    fields: { title: "Roof", state: "blocked", kind: null, blockedBy: [1, 4] },
    codes: ["missing-created", "numbered-title", "bold-dialect", "prose-blockers"],
    fixed: "# Roof\n\nStatus: open\nBlocked by: 01, 04\n\n**What to build:** A roof.\n",
    context: BLOCKERS,
  },
  {
    name: "bold fields first, a trailing `.`, None and later sections kept",
    file: "issues/41-gate.md",
    input: [
      "# 41 — Gate",
      "",
      "**Status:** resolved.",
      "",
      "**Blocked by:** None (can start now)",
      "",
      "**What to build:** A gate.",
      "",
      "**Status:** a later bold Status is body text",
      "",
      "## Answer",
      "",
      "Built.",
      "",
    ].join("\n"),
    fields: { title: "Gate", state: "resolved", kind: null, blockedBy: [] },
    codes: [
      "closed-date",
      "missing-created",
      "numbered-title",
      "bold-dialect",
      "legacy-status",
      "none-spelling",
    ],
    fixed: [
      "# Gate",
      "",
      "Status: resolved",
      "Blocked by: none",
      "",
      "**What to build:** A gate.",
      "",
      "**Status:** a later bold Status is body text",
      "",
      "## Answer",
      "",
      "Built.",
      "",
    ].join("\n"),
  },
];

/** A shape outside the legacy set: unparseable, never guessed at. */
export interface UnparseableRow {
  name: string;
  input: string;
  /** The reader's reason, as `check` reports it after `unparseable: `. */
  reason: string;
  line: number | null;
}

export const unparseableRows: UnparseableRow[] = [
  {
    name: "a blocker range",
    input: file("Step", "Status: open", "Blocked by: 01–04 (the lot)", CREATED),
    reason: "Blocked by: not a ticket number: 01–04 (the lot)",
    line: null,
  },
  {
    name: "a blocker range with spaces",
    input: file("Step", "Status: open", "Blocked by: 01 – 04", CREATED),
    reason: "Blocked by: not a ticket number: 01 – 04",
    line: null,
  },
  {
    name: "a blocker named by title only",
    input: file("Step", "Status: open", "Blocked by: the frame", CREATED),
    reason: "Blocked by: not a ticket number: the frame",
    line: null,
  },
  {
    name: "a number followed by more prose",
    input: file("Step", "Status: open", "Blocked by: 01 and 04", CREATED),
    reason: "Blocked by: not a ticket number: 01 and 04",
    line: null,
  },
  {
    name: "a dated Status with prose",
    input: file("Step", "Status: resolved 2026-12-01 — done early", "Blocked by: none", CREATED),
    reason: "Status: unknown resolved 2026-12-01 — done early",
    line: null,
  },
  {
    name: "a Type suffix other than (AFK) or (HITL)",
    input: file(
      "Step",
      "Type: task (HITL — ask first)",
      "Status: open",
      "Blocked by: none",
      CREATED,
    ),
    reason: "Type: unknown task (HITL — ask first)",
    line: null,
  },
  {
    name: "Status: claimed beside a Claim line",
    input: file(
      "Step",
      "Status: claimed",
      "Blocked by: none",
      "Claim: Pat Doe [a1b2c3d4] 2026-12-17T09:00Z",
      CREATED,
    ),
    reason: "Claim and Status: claimed together",
    line: null,
  },
  {
    name: "a triage Status beside a different Role",
    input: file("Step", "Role: ready-for-agent", "Status: needs-info", "Blocked by: none", CREATED),
    reason: "Role: ready-for-agent and Status: needs-info together",
    line: null,
  },
  {
    name: "a triage Status on a Decision ticket",
    input: file("Step", "Type: research", "Status: needs-triage", "Blocked by: none", CREATED),
    reason: "Type and Status: needs-triage together",
    line: null,
  },
  {
    name: "a bold field running on over two lines",
    input: "# Step\n\n**Status:** open\n\n**Blocked by:** 01 (the base),\n04 (the frame)\n",
    reason: "**Blocked by:** paragraph spans lines",
    line: 5,
  },
  {
    name: "a bold dialect with no Status",
    input: "# Step\n\n**What to build:** A step: small.\n\n**Blocked by:** None\n",
    reason: "missing Status",
    line: null,
  },
  {
    name: "bold fields spelled without their colon",
    input: "# Step\n\n**Status** open\n\n**Blocked by** none\n",
    reason: 'expected "Key: value"',
    line: 3,
  },
];
