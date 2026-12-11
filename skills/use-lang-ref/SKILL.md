---
name: use-lang-ref
description: Use when writing, editing or reviewing code in a language you are unsure of. Loads the project's `<lang>-ref.md` reference card if one exists.
---

## Find the card

1. Take the language from the user's request, or from the files being edited.
2. Glob `*-ref.md` in the project root. Pick the file whose name matches the language, ignoring case and punctuation (`C++` matches `cpp-ref.md`).
3. Found: read it in full before writing any code.
4. Not found: tell the user no card exists for that language, suggest running `lang-ref-builder`, and stop.

### Completion Criterion

- The card is read, or you have stopped with that message.

## Apply it

- Use the card's patterns rather than inventing equivalents, and heed its warnings.
- Treat entries marked `unverified` as unconfirmed, and say so when you rely on one.
- Where the card is silent or unsure, say so and offer to extend it with `lang-ref-builder`. Do not guess.
- Name the card section behind any non-obvious choice.

### Completion Criterion

- Every pattern in your output comes from the card.
- Every gap is flagged.
