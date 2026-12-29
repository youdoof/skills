# Reference

A description of the machinery, consulted in the middle of work. The reader needs to find a fact and trust it.

## Shape

- Mirror the structure of the thing described: its modules, commands, endpoints or config keys, in its own order.
- Give every entry of a kind the same fields in the same order. For a command: synopsis, description, arguments, options with defaults, exit codes, errors, example.
- Use tables for sets of like items, and headings the reader can jump to.

## Writing it

- State facts: "Returns `null` when the key is absent."
- Open each entry with the rule in one or two plain sentences, then an example, then exceptions. A paragraph holding several facts is a list or table waiting to be made.
- Be complete within the stated scope, and state the scope at the top.
- Include limits, defaults, units, types, error messages and version differences.
- Give warnings as facts: "Must be called before `connect()`."
- Use a short example to illustrate an entry, without turning it into steps.
- Keep one term for one thing, matching the code's own name.
- If the project generates reference from source, improve the source comments instead of writing a second copy.

## Checklist

- You listed the items from the source, and each one has an entry or is named as out of scope.
- Defaults and types were read from the code or the tool's own help output.
- Entries of one kind have identical structure.
- A reader can find the main rule of an entry without reading past its first lines.
- Advice, opinion, history and step sequences are links.
