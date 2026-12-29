---
name: diataxis
description: "Draft one near-final technical document from the current workspace using Diátaxis: ask one opening question, place the need as a tutorial, how-to guide, reference or explanation, then write it from evidence and edit it. Use when the user wants a README, guide, walkthrough, reference page or background doc written, wants an existing doc sorted out or split because it mixes purposes, or asks what kind of doc they need."
---

# Diátaxis

Every document serves one reader **need**, and there are four: learning, doing, looking up and understanding. A page that serves two serves both badly. Find the need, write only for it, and link to the rest.

The user should receive a draft they would change in places, not one they would rewrite. Two things get it there: facts taken from the workspace, and the editing passes done before they see it.

Based on [Diátaxis](https://diataxis.fr/) by Daniele Procida.

## The compass

| The content…      | …and serves the reader's… | Mode         | The reader is asking      | Read before drafting                         |
| ----------------- | ------------------------- | ------------ | ------------------------- | -------------------------------------------- |
| directs action    | study                     | tutorial     | "Can you teach me to…?"   | [tutorial.md](references/tutorial.md)       |
| directs action    | work                      | how-to guide | "How do I…?"              | [how-to.md](references/how-to.md)           |
| describes what is | work                      | reference    | "What is… exactly?"       | [reference.md](references/reference.md)     |
| describes what is | study                     | explanation  | "Why…?"                   | [explanation.md](references/explanation.md) |

Tutorial and how-to guide are the pair most often confused. Difficulty does not separate them: a tutorial can be advanced and a how-to guide simple. In a tutorial the writer chooses the goal and is responsible for the reader's success. In a how-to guide the reader arrives with a goal and enough competence to pursue it.

Users name documents loosely. "Tutorial" often means a how-to guide, so place the need, not the label.

## Proof is not content

A document has a **reader** and often an **auditor**: someone who wants to know how each claim was checked. Test dates, build numbers, exact setups, citations and "this was run by…" serve the auditor. Written into the reader's sentences, they bury the answer, and a page can be true in every line and still be useless.

Give each its own place. The reader's page states the fact, with a short mark of its standing if the project uses one, such as a label or "not verified". The proof goes where the project keeps it, or in a companion file or collapsed note, with a link from the page. Move proof whole; it is worth keeping.

Marks of standing can bury the answer too. Where neighbouring claims share a label, state it once for the group, and gather unverified claims in one short place. Copy labels exactly as the project writes them.

Limits that change what the reader should do are content, and stay: "only in version 7", "not tested on Windows".

## Drafting a document

### 1. Sweep the workspace

Look before asking, so the question is about this project. Skim the README, existing docs, manifests, entry points, examples, tests and recent commits. Note what the project does, who uses it, which docs exist, and which need has no doc.

Done when you can name two or three documents this workspace plausibly needs, each with its reader.

### 2. Ask the opening question

Ask one question, then wait:

> Who will open this, and what are they trying to do at that moment?

Offer two to four answers drawn from the sweep, your recommendation first, each one a concrete reader and situation:

> 1. Someone who just installed the CLI and has never used it (tutorial) — recommended, nothing covers this yet
> 2. A maintainer cutting a release who needs the steps (how-to guide)
> 3. A contributor asking why the lock file exists (explanation)

When the request already says who the reader is and what they need, state your reading of it in one line and carry on. Look up facts yourself; ask the user only for what the workspace cannot tell you.

### 3. Place it

Apply the compass and state the result in one line: mode, reader, working title, file path. Follow the project's existing docs layout, and create only the file being written; sections form as documents accumulate.

When the answer spans two needs, write the more urgent one now and list the other as a follow-up. A README is the usual exception: it is a front door, so keep it to what the project is, the shortest path to using it, and links onward.

### 4. Gather the evidence

Read the mode's file from the compass table, then collect every fact the draft will rest on: names, flags, defaults, outputs, errors, reasons. Each comes from a file you read or a command you ran. Run the commands the document tells its reader to run when that is safe, in a temporary directory; leave alone anything that deploys, publishes, deletes or spends.

Mark what you cannot confirm as `TODO(verify): …`. Reasons for a design are the likeliest thing to be missing, since code shows what and seldom why. Ask the user for those together, once.

Leave out secrets and anything the workspace's own rules keep private.

Done when every claim you plan to make has a source or a TODO.

### 5. Draft

Write the whole document in its mode, answer first: each section opens with what the reader came for, and conditions and exceptions follow in order of how often they matter. Take the first example from the reader's own work, with names and values they would recognise, and say in plain words what its result means to them. Use words this reader knows, and explain a needed term where it first appears. When material from another mode turns up, link to the doc that covers it, or add it to the follow-ups if none exists.

### 6. Edit

Three passes, in this order, all before the user sees the draft:

1. **Mode**: take each paragraph through the compass. Move out whatever belongs to another mode and whatever is there only as proof, then work through the checklist at the end of the mode's file.
2. **Compact**: cut sentences that repeat, announce or hedge without adding information. Then ask of each remaining fact whether it changes what this reader does; if not, move it to the proof or a linked page. Keep full sentences, and every warning and condition the reader needs; the reader is a person, so telegraphic compression is the wrong tool.
3. **Humanize**: run the `humanizer` skill on the file if it is available. Otherwise read the draft for stock AI phrasing (staged openers, "not just X but Y", forced threes, summary closers) and rewrite those passages plainly.

Then compare the result with the evidence from step 4. Editing passes can quietly alter a default or drop a condition.

### 7. Hand over

Give the path and mode, the open TODOs, what you ran and what you did not, and up to three follow-up documents with their modes. Keep the draft itself out of the message.

## Improving an existing document

1. Label each section with its mode and tell the user where the modes collide.
2. Name the need the document mostly serves. That becomes its mode.
3. Propose the single change that helps its reader most, usually moving one misplaced block out. Make it once the user agrees, updating any links to what moved.
4. When rewriting or shortening, list the facts, warnings and labels in the original first. Afterwards account for each one: kept, moved (where), or dropped (why). Tell the user what was dropped.
5. Run the edit passes on what changed, then offer the next change.

Work in small finished steps; each one should leave the docs better if nobody continues. For a full documentation site for a library, use the `perfect-docs` skill if it is available.
