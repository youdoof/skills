---
name: straitjacket
description: Fit a codebase with a straitjacket — hard gates (strict type check, lint, tests, format, one-command verify, CI) so broken code cannot land. Use when starting a new project, when a repo lacks or has loose type checking, linting, tests, format, or CI, or mid-feature when the repo's gates are too loose to catch what the feature could break.
---

# Straitjacket

An agent does not outperform its environment. Fit the jacket and the walls catch every mistake; effort alone leaks. The jacket is a set of **gates**: checks the code must pass to land, wired so they run themselves.

## Which situation are you in?

- **Greenfield** — scaffold the full jacket first, code second. Every gate lands before the first feature.
- **Retrofit** — audit what exists, then wire every gate hard and [ratchet](#the-ratchet) the existing violations down.
- **Mid-feature** — pause the feature. Fit the **minimum viable jacket**: only the gates that catch what this feature could break, wired hard. Resume the feature once the jacket is on.

All three converge on the same fitting sequence.

## Fitting the jacket

1. **Read the environment.** `package.json`, `pyproject.toml`, `Cargo.toml`, existing configs confess what tooling is standard here. Audit what gates already exist and how loose they are.
2. **Pick tooling** per the protocol below.
3. **Wire each gate as one command** — deterministic, no network, exits non-zero on failure. Chain every gate into **verify**: a single script (`npm run verify`, `make verify`, whatever the project speaks).
4. **Demonstrate red-then-green.** Break something on purpose, watch the gate fail, fix it, watch it pass. A gate that has never gone red is decoration; the demonstration is what proves the wall holds.
5. **Wire the enforcers.** Pre-commit hooks run the fast gates on every commit. CI runs verify and nothing else, on every push. With no CI host detected, verify alone is the jacket — wire CI when a host appears.
6. **Write the instruction layer.**
7. **Update the ledger.**

**Done** means all five hold:

1. Every gate demonstrated red-then-green
2. Verify passes on the real codebase
3. CI wired and verify-only (where a host exists)
4. Instruction layer written, hook inventory included
5. Ledger recorded; every entry carries a route to zero

## The gate inventory

The target — always, for every project, no per-project debate:

| Gate | Bar |
|---|---|
| Type check | Strict mode on |
| Lint | Zero errors; warnings per the project's existing convention |
| Tests | Suite exists and runs in verify; grows with the code |
| Format check | Enforced, not hand-formatted |
| Verify | One command chaining every gate |
| CI | Runs verify on every push; blocks a red build |
| Instruction layer | See below |

## Tooling protocol

- **Standard tool for the language, already available**: proceed silently.
- **New dependency required**: propose it first, with a one-line reason, and wait.
- **No tool exists for a needed gate**: propose "install X" vs "build a small gate script". Building is the last resort, and a built gate meets the same bar as an installed one: one command, deterministic, wired into the same plumbing as the rest.

## The instruction layer

`CLAUDE.md` / `AGENTS.md` is the jacket's instruction card — the soft tier, read by every future session:

- **How to run each gate** and what verify chains.
- **The hook inventory**: which hooks exist, what each runs, where they're configured.
- **The ledger** (below).
- **The conventions the gates cannot catch** — the judgment calls walls can't make.

## The ratchet

Gates go on hard the day they land: CI fails on red, from now. Where pre-existing violations can't be fixed in this pass, record a **baseline** per gate; the baseline only shrinks, and each entry names its route to zero — which module first, which setting to raise next.

Each invocation tightens as far as the codebase stays green, then records the remaining gap in the **ledger** — a per-gate list in the instruction layer of what's still loose and the route to zero:

```markdown
## Ratchet ledger
- typecheck: strict mode ON, green
- lint: 43 pre-existing violations in lint-baseline.txt (route: fix `legacy/` first)
- tests: coverage gate absent — add threshold once the suite exceeds 50 tests
```

The next invocation reads the ledger and continues from it. A run that tightens nothing reports that and stops. The ratchet turns one way.
