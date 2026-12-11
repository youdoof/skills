# skills

Agent skills, installable with [npx skills](https://github.com/vercel-labs/skills):

```sh
npx skills add youdoof/skills -g                       # every skill
npx skills add youdoof/skills --skill straitjacket -g  # one skill
```

## skills/straitjacket

Fit a codebase with a straitjacket: hard gates (strict type check, lint, tests, format check, one-command verify, CI) wired so broken code cannot land. Supports greenfield scaffolding, retrofitting existing repos, and mid-feature tightening, with a one-way ratchet across repeated invocations.

Based on point 5 of [Matt Pocock's post](https://x.com/mattpocockuk/status/2107749763789578692) — *"But what if I constrain the agent? Put it in a straitjacket?"* — an idea he returns to often.

## skills/lang-ref-builder

Learn a programming language by running it, not reading about it. Each construct gets a litmus test: a minimal program that exercises only that construct, executed against the real compiler or interpreter with its output recorded. The result is `<lang>-ref.md`, a reference card with the most common constructs up top and one dependency-ordered entry each — when to reach for it, why over the alternatives, and the pitfalls that break it.

Works from a spec, example code, or both, and stays honest: anything that was never run is marked `unverified`. Invoked explicitly by you rather than automatically by the agent.

## skills/use-lang-ref

The other half of the pair. Before writing any code in an unfamiliar language, it finds the project's `<lang>-ref.md`, reads it in full, and follows its patterns instead of inventing equivalents. Where the card is silent or unsure, it says so and offers to extend the card rather than guessing.

Build the card once with `lang-ref-builder`, then this skill keeps every later edit inside it.

## License

[MIT](LICENSE)
