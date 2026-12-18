import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { commandNames } from "../../skills/pocket/scripts/run.ts";
import { ticket, tree } from "./fixtures.ts";
import { pocket } from "./harness.ts";

/**
 * contract-v1.json pins every `--json` key and its JSON type. Keys are only
 * ever added while the envelope says `"pocket": 1`: a key that vanishes or
 * changes type fails here, and a new key fails until it is added to the file.
 */
type Shape = Record<string, string>;
interface Contract {
  envelope: Shape;
  error: Shape;
  errorDetail: Shape;
  commands: Record<string, Shape>;
  /** One element of `list --json` `tickets`, as a parsed ticket with a kind. */
  listTicket: Shape;
  /** One element of `check --json` `findings`, for a finding with a ticket and a line. */
  checkFinding: Shape;
  /** `list --json` outside every effort: the effort summary instead of tickets. */
  listSummary: Shape;
  /** One element of a summary's `efforts`. */
  effortSummary: Shape;
  /** Keys added to `error` when a per-effort command runs outside every effort. */
  errorEfforts: Shape;
}

const contract = JSON.parse(
  readFileSync(new URL("contract-v1.json", import.meta.url), "utf8"),
) as Contract;

/** One `--json` invocation per command that succeeds in a fresh setup. */
const invocations: Record<string, (t: TestContext) => Promise<string>> = {
  help: async () => (await pocket(["help", "--json"])).stdout,
  frontier: async (t) => {
    const root = tree(t, {
      "issues/01-one.md": ticket({ title: "One", status: "wontfix" }),
      "issues/02-two.md": ticket({ title: "Two", blockedBy: "01" }),
    });
    return (await pocket(["frontier", "--json"], { cwd: join(root, "issues") })).stdout;
  },
  show: async (t) => {
    const root = tree(t, {
      "issues/01-one.md": ticket({ title: "One", claim: "Pat Doe [a1b2c3d4] 2026-12-18T09:00Z" }),
    });
    return (await pocket(["show", "1", "--json"], { cwd: root })).stdout;
  },
  list: async (t) => (await pocket(["list", "--json"], { cwd: listEffort(t) })).stdout,
  claim: async (t) => {
    const root = tree(t, { "issues/01-one.md": ticket({ title: "One" }) });
    return (await pocket(["claim", "1", "--json", "--as", "bot-7"], { cwd: root })).stdout;
  },
  check: async (t) => (await pocket(["check", "--json"], { cwd: listEffort(t) })).stdout,
  new: async (t) => {
    const root = tree(t, { "issues/01-one.md": ticket({ title: "One" }) });
    return (await pocket(["new", "Two", "--json"], { cwd: root, stdin: "Body.\n" })).stdout;
  },
  set: async (t) => {
    const root = tree(t, { "issues/01-one.md": ticket({ title: "One" }) });
    return (await pocket(["set", "1", "--role", "needs-info", "--json"], { cwd: root })).stdout;
  },
  release: async (t) => {
    const root = tree(t, {
      "issues/01-one.md": ticket({ title: "One", claim: "- [bot-7] 2026-12-18T09:00Z" }),
    });
    return (await pocket(["release", "1", "--json", "--as", "bot-7"], { cwd: root })).stdout;
  },
  comment: async (t) => {
    const root = tree(t, { "issues/01-one.md": ticket({ title: "One" }) });
    return (await pocket(["comment", "1", "-m", "Hi", "--json", "--as", "bot-7"], { cwd: root }))
      .stdout;
  },
  resolve: async (t) => {
    const root = tree(t, {
      "map.md": "# Map\n\n## Decisions so far\n",
      "issues/01-one.md": ticket({ title: "One", type: "grilling" }),
    });
    return (
      await pocket(["resolve", "1", "--gist", "yes", "--json", "--as", "bot-7"], {
        cwd: root,
        stdin: "Yes.\n",
      })
    ).stdout;
  },
  close: async (t) => {
    const root = tree(t, {
      "map.md": "# Map\n\n## Out of scope\n",
      "issues/01-one.md": ticket({ title: "One", type: "research" }),
    });
    return (
      await pocket(["close", "1", "out-of-scope", "-m", "No.", "--json", "--as", "bot-7"], {
        cwd: root,
      })
    ).stdout;
  },
  reopen: async (t) => {
    const root = tree(t, {
      "map.md": "# Map\n\n## Out of scope\n\n- [One](issues/01-one.md): No.\n",
      "issues/01-one.md": ticket({
        title: "One",
        type: "research",
        status: "out-of-scope",
        body: "## Answer\n\nNo.\n",
      }),
    });
    return (await pocket(["reopen", "1", "--json"], { cwd: root })).stdout;
  },
};

function listEffort(t: TestContext): string {
  return tree(t, { "issues/01-one.md": ticket({ title: "One", type: "task" }) });
}

function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function shapeOf(envelope: Record<string, unknown>): Shape {
  return Object.fromEntries(Object.entries(envelope).map(([key, value]) => [key, jsonType(value)]));
}

void test("every command is pinned in contract-v1.json and has a contract invocation", () => {
  assert.deepEqual(Object.keys(contract.commands).sort(), [...commandNames()].sort());
  assert.deepEqual(Object.keys(invocations).sort(), [...commandNames()].sort());
});

for (const [name, invoke] of Object.entries(invocations)) {
  void test(`${name} --json matches contract-v1.json`, async (t) => {
    const envelope = JSON.parse(await invoke(t)) as Record<string, unknown>;
    assert.deepEqual(shapeOf(envelope), { ...contract.envelope, ...contract.commands[name] });
    assert.equal(envelope["command"], name);
    assert.equal(envelope["ok"], true);
  });
}

void test("an error --json envelope matches contract-v1.json", async () => {
  const envelope = JSON.parse((await pocket(["frobnicate", "--json"])).stdout) as Record<
    string,
    unknown
  >;
  assert.deepEqual(shapeOf(envelope), { ...contract.envelope, ...contract.error });
  assert.deepEqual(shapeOf(envelope["error"] as Record<string, unknown>), contract.errorDetail);
});

void test("a list --json ticket matches contract-v1.json", async (t) => {
  const envelope = JSON.parse(
    (await pocket(["list", "--json"], { cwd: listEffort(t) })).stdout,
  ) as {
    tickets: Record<string, unknown>[];
  };
  assert.deepEqual(envelope.tickets.map(shapeOf), [contract.listTicket]);
});

void test("a check --json finding matches contract-v1.json", async (t) => {
  const root = tree(t, { "issues/01-one.md": ticket({ title: "One", blockedBy: "09" }) });
  const envelope = JSON.parse((await pocket(["check", "--json"], { cwd: root })).stdout) as {
    findings: Record<string, unknown>[];
  };
  assert.deepEqual(envelope.findings.map(shapeOf), [contract.checkFinding]);
});

function scratchEffort(t: TestContext): string {
  return tree(t, {
    ".scratch/alpha/map.md": "# Alpha\n",
    ".scratch/alpha/issues/01-one.md": ticket({ title: "One", type: "task" }),
    "src/readme.txt": "",
  });
}

void test("list --json outside every effort matches contract-v1.json", async (t) => {
  const envelope = JSON.parse(
    (await pocket(["list", "--json"], { cwd: join(scratchEffort(t), "src") })).stdout,
  ) as Record<string, unknown> & { efforts: Record<string, unknown>[] };
  assert.deepEqual(shapeOf(envelope), { ...contract.envelope, ...contract.listSummary });
  assert.deepEqual(envelope.efforts.map(shapeOf), [contract.effortSummary]);
});

void test("an outside-every-effort error --json matches contract-v1.json", async (t) => {
  const envelope = JSON.parse(
    (await pocket(["frontier", "--json"], { cwd: join(scratchEffort(t), "src") })).stdout,
  ) as { error: Record<string, unknown> & { efforts: Record<string, unknown>[] } };
  assert.deepEqual(shapeOf(envelope.error), { ...contract.errorDetail, ...contract.errorEfforts });
  assert.deepEqual(envelope.error.efforts.map(shapeOf), [contract.effortSummary]);
});
