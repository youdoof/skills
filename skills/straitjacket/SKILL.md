---
name: straitjacket
description: "Fit a codebase with a straitjacket: strict type check, lint, tests, format, one-command verify and CI, so broken code cannot land. Use when starting a project, when type checking, linting, tests, format, or CI are missing or loose, mid-feature when the gates cannot catch what the feature could break, or to refit a repo that already has a jacket or ratchet ledger."
---

# Straitjacket

An agent does not outperform its environment. Fit the jacket and every mistake hits a gate; effort alone leaks. The jacket is a set of **gates**: checks the code must pass to land, wired so they run themselves.

## Which situation are you in?

- **Greenfield**: scaffold the full jacket first, code second. Every gate lands before the first feature.
- **Retrofit**: audit what exists, then wire every gate hard and [ratchet](#the-ratchet) the existing violations down.
- **Mid-feature**: pause the feature. Fit the **minimum viable jacket**: the gates for what this feature touches, wired hard. Types or data shapes: type check. Behavior or logic: tests. Many files or modules: lint and format. Build, config or dependencies: verify and CI. Resume the feature once the jacket is on.
- **Refit**: the repo already wears a jacket. Read its gates doc and ledger, then audit against the [inventory](#the-gate-inventory) below, row by row: the jacket may predate a gate listed there. Close what you can and move a sprawling instruction layer into [its current shape](#the-instruction-layer).

All four converge on the same fitting sequence.

## Fitting the jacket

1. **Read the environment.** `package.json`, `pyproject.toml`, `Cargo.toml`, existing configs confess what tooling is standard here. Audit what gates already exist and how loose they are. In a monorepo, scope each gate per package and keep one root verify.
2. **Pick tooling** per the protocol below.
3. **Wire each gate as one command**: deterministic, no network, exits non-zero on failure. Chain every gate into **verify**, a single script (`npm run verify`, `make verify`, whatever the project speaks). A failing gate names the rule broken and the fix, so the message teaches it at the moment it matters.
4. **Demonstrate red-then-green** for every gate. Read [references/red-then-green.md](references/red-then-green.md) for the break to use per gate.
5. **Wire the enforcers.** CI runs verify on every push, calling the script rather than repeating its gates. A check that can't live in verify (it needs the network, another toolchain or another OS) is one command with its own CI job. Pre-commit runs verify too when it finishes in seconds, otherwise its fast gates. With no CI host, the hook is the only enforcer, so it runs all of verify; wire CI when a host appears.
6. **Set the ratchet.** Record baselines and wire the checks that keep them one-way. Read [references/ratchet.md](references/ratchet.md) for the mechanism per tool.
7. **Write the instruction layer**: the card and the gates doc. Read [references/instruction-layer.md](references/instruction-layer.md) for the shape of both.
8. **Update the ledger**: add each gap this pass leaves, delete each gap it closed.

**Done** means all six hold:

1. Every gate demonstrated red-then-green, one line per gate in the final report
2. Verify passes on the real codebase
3. Enforcers wired: CI calling verify where a host exists, with the final report naming the branch-protection step the user must take to require it; a pre-commit hook running all of verify where none does
4. Ratchet checks wired and demonstrated red (baseline growth, loosened gate config, lowered threshold)
5. Instruction layer written: every line of the card passes its test, and everything else about the gates is in the gates doc. The final report says where that doc is, and that it can move if the card's pointer moves with it
6. Every inventory row is either fully met or has a ledger entry with a route to zero, and the ledger holds nothing else

When verify cannot go green on the real codebase even with a baseline, stop and report the blocker.

## The gate inventory

The target, always, for every project, no per-project debate:

| Gate | Bar |
|---|---|
| Type check | Strict mode on |
| Lint | Zero errors; warnings per the project's existing convention |
| Tests | Suite exists and runs in verify; grows with the code. Greenfield starts with a real smoke test of the entry point |
| Format check | Enforced, not hand-formatted |
| Ratchet check | Baselines only shrink; gate configs and thresholds only tighten |
| Verify | One command chaining every gate |
| Enforcers | CI runs verify on every push and blocks a red build; pre-commit hook installed |
| Instruction layer | See below |

## Tooling protocol

- **Standard tool for the language, already available**: proceed silently.
- **New dependency required**: propose it first, with a one-line reason, and wait. In an unattended run, fit what is available, record the proposal in the ledger, and continue.
- **No tool exists for a needed gate**: propose "install X" vs "build a small gate script". Building is the last resort, and a built gate meets the same bar as an installed one: one command, deterministic, wired into the same plumbing as the rest.

## The instruction layer

Two places, split by when they are read:

- **The card**: a short section in `AGENTS.md` / `CLAUDE.md`, loaded into every session. A line belongs here when an agent needs it *before* any gate runs: the verify command, which extra check a change calls for, hook setup after a clone, the ratchet rule, the conventions gates can't catch, and the pointer to the gates doc.
- **The gates doc**: one file for everything else about the gates, ledger included, opened when a gate fails in a way its message doesn't explain, or when gates change. The card's pointer is how later sessions find it, wherever it lives. Place it by the first that applies:
  1. where the user asked for it
  2. beside the repo's existing docs for agents or contributors
  3. `docs/gates.md`, or `GATES.md` at the root when there is no `docs/` or `docs/` is published as a site

A new gate costs the card at most one line. What a gate checks is already in its config, its script and its failure message; the gates doc adds only what those can't say.

## The ratchet

Gates go on hard the day they land: CI fails on red, from now. Where pre-existing violations can't be fixed in this pass, record a **baseline** per gate; the baseline only shrinks, and each entry names its route to zero: which module first, which setting to raise next.

When a gate fails, fix the code. A loosened gate (new suppression, raised baseline, lowered threshold, relaxed config, skipped test) needs the user's say-so and a reason written beside it. Verify enforces the one-way turn: it fails when a baseline grows or a gate config loosens.

Each invocation tightens as far as the codebase stays green, then records what is still loose in the **ledger**, a section of the gates doc. The ledger is a to-do list of gaps:

```markdown
## Ratchet ledger
- lint: 43 violations in lint-baseline.txt (route: fix `legacy/` first)
- tests: no coverage gate (route: add a threshold once the suite exceeds 50 tests)
- CI: Windows job wired, never run (route: push a branch, watch it pass)
```

An entry leaves when its gap closes, and an empty ledger means the jacket is fully tight. Proof that a gate is green (run ids, dates, test counts) lives in CI history and commit messages.

The next invocation continues from the ledger. A run that tightens nothing reports that and stops. The ratchet turns one way.
