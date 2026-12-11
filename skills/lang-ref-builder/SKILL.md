---
name: lang-ref-builder
description: Discover a programming language's syntax by verifying each construct with a litmus test, then document everything in a reference card.
disable-model-invocation: true
---

## Prerequisites

Confirm with the user before starting:

- The language name.
- The input: a **spec** (PDF, text or markdown docs), **examples** (code files showing real usage), or both.
- Whether an implementation (compiler or interpreter) is in PATH. Check it yourself. It is optional but preferred.

**No implementation:** ask the user to run each litmus test and paste the output. Any construct that never gets run is marked `unverified` in the card. Never mark something verified from the spec alone.

---

## Phase 1: Plan

1. **Read the input and list its constructs.**
   - Spec: a construct is essential if ordinary programs can't avoid it, optional otherwise.
   - Examples: a construct is essential if it appears in multiple samples, optional if it appears once.
   - Both: take the union.
2. **Order the list.** Dependencies before dependents, then simplest and most frequent first.
3. **Present the plan.** The user adds, removes or reorders. The **practical subset** is the essential constructs plus whatever the user adds.

### Completion Criterion

- Every essential construct has its own entry in the plan.
- No entry appears before something it depends on.
- The user has confirmed the plan.

---

## Phase 2: Build

Interim files go in `scratch/` in the project root.

1. **For each construct in the plan**, write a litmus test: a minimal program that exercises only that construct, about ten lines of core logic at most. Run it. Record the command, the output, and what the run showed: naming conventions, idioms, and what fails.
2. **Compose two or three verified constructs** in one program to confirm they work together.
3. **Ask before going beyond the practical subset.**

### Completion Criterion

- Every construct has a litmus test with recorded output, or is marked `unverified`.
- Two or three constructs have been composed successfully.
- Notes come from execution, not from restating the spec.
- The user has approved any extension beyond the practical subset.

---

## Phase 3: Document

Write `<lang>-ref.md` in the project root. `<lang>` is the language name lowercased, with `++` written `pp`, `#` written `sharp`, and any other non-alphanumeric run replaced by `-` (`c++` becomes `cpp`, `F#` becomes `fsharp`).

The card teaches the language. It says when to reach for each construct, why over the alternatives, and what breaks otherwise.

1. **Quick-reference at the top.** The most common constructs in priority order, one line of syntax each, linked to the entry below. Add the cross-cutting concerns: error handling, modules, and the like.
2. **One entry per construct**, in dependency order:
   - The litmus test and its verified output.
   - When to use it and why over the alternatives.
   - Pitfalls and non-idiomatic equivalents to avoid, written as warnings.
3. **Re-run every example copied into the card.** Fix any that no longer match.

### Completion Criterion

- `<lang>-ref.md` exists in the project root.
- Every entry has a verified (or `unverified`) example and a when, why and pitfall note.
- Every quick-reference line links to its entry.
