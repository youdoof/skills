# skills

Agent skills, installable with [npx skills](https://github.com/vercel-labs/skills):

```sh
npx skills add youdoof/skills -g                       # every skill
npx skills add youdoof/skills --skill straitjacket -g  # one skill
```

## skills/straitjacket

Fit a codebase with a straitjacket: hard gates (strict type check, lint, tests, format check, one-command verify, CI) wired so broken code cannot land. Supports greenfield scaffolding, retrofitting existing repos, mid-feature tightening, and refitting a repo that already has a jacket, with a one-way ratchet across repeated invocations. Your `AGENTS.md` gets a short card; gate details and the list of what's still loose go in one separate doc.

Based on point 5 of [Matt Pocock's post](https://x.com/mattpocockuk/status/2107749763789578692): *"But what if I constrain the agent? Put it in a straitjacket?"* He returns to this idea often.

## skills/lang-ref-builder

Learn a programming language by running it, not reading about it. Each construct gets a litmus test: a minimal program that exercises only that construct, executed against the real compiler or interpreter with its output recorded. The result is `<lang>-ref.md`, a reference card with the most common constructs up top and one dependency-ordered entry each — when to reach for it, why over the alternatives, and the pitfalls that break it.

Works from a spec, example code, or both, and stays honest: anything that was never run is marked `unverified`. Invoked explicitly by you rather than automatically by the agent.

## skills/use-lang-ref

The other half of the pair. Before writing any code in an unfamiliar language, it finds the project's `<lang>-ref.md`, reads it in full, and follows its patterns instead of inventing equivalents. Where the card is silent or unsure, it says so and offers to extend the card rather than guessing.

Build the card once with `lang-ref-builder`, then this skill keeps every later edit inside it.

## skills/pocket

An unofficial add-on for [mattpocock/skills](https://github.com/mattpocock/skills): a zero-dependency CLI for its local-markdown issue tracker. `pocket frontier` answers "what can I take?" in one cheap call, and every header write (claim, resolve, close, comment, relabel, map index lines) is one atomic command run under a lock, validated before it writes. The skill ships a replacement `docs/agents/issue-tracker.md` that maps the verbs the upstream skills already use onto pocket commands, so those skills drive it unchanged.

Install and repo setup are in [the skill](skills/pocket/SKILL.md).

## skills/diataxis

Draft one technical document that is close to finished, using [Diátaxis](https://diataxis.fr/) by Daniele Procida. It looks over your workspace, asks who will open the document and what they are trying to do, and places the answer as a tutorial, how-to guide, reference or explanation. It then writes from facts it read or commands it ran, and edits for purpose, length and AI phrasing before you see it. Anything it could not confirm is marked `TODO(verify)`.

It also works on existing docs that mix purposes, one change at a time. The last editing pass uses the `humanizer` skill when you have it installed.

## License

[MIT](LICENSE)
