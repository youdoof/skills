# The card and the gates doc

Shapes to adapt, with example commands. Drop any part the repo has no use for.

## The card, in `AGENTS.md` / `CLAUDE.md`

```markdown
## Gates

Run `make verify` before calling a change done. After a fresh clone: `git config core.hooksPath .githooks`.

| Also run | When you change |
|---|---|
| `make check-site` | `site/`, or anything in `docs/` |

When a gate fails, fix the code. Loosening one (suppression, baseline, threshold, config, skipped test) needs the user's say-so and a reason beside it.

Before adding or changing a gate, or when a failure message isn't enough, read `docs/agents/gates.md`. It also lists what is still loose.

Conventions the gates cannot catch:
- Tests come before the code they cover.
```

The table lists only checks that sit outside verify, because they need a network, another toolchain or another OS. With none, leave it out.

## The gates doc

```markdown
# Gates

## Notes
### check-site
Not in verify: it needs Node and the network. Reads `docs/` through the generator, so a docs edit can fail it.

## Ratchet ledger
- lint: 43 violations in lint-baseline.txt (route: fix `legacy/` first)
```

A gate earns a note for a hidden dependency, the reason behind a surprising choice, or a step to repeat when extending it. Gates without one need no heading.

## Moving an existing layer into this shape

Sort every line of the old gate and ledger sections:

| The line | Goes to |
|---|---|
| Needed before any gate runs | The card |
| Hidden dependency, reason, or how to extend a gate | The gates doc |
| Restates a config, script or failure message | Deleted |
| Rule the failure message should state but doesn't | The message, then deleted |
| Ledger entry with an open gap | The ledger, with its route to zero |
| Ledger entry that is green | Deleted |

Then search the repo for links and instructions that name the old location, such as a release runbook that updates the ledger, and update each one.

Done when every old line is accounted for and nothing points at the old location.
