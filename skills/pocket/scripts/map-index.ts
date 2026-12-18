/** The map file of an effort, relative to the effort. */
export const MAP_FILE = "map.md";

/** The structured sections of a map, by their exact headings. Fog stays prose: only these are checked. */
export const MAP_SECTIONS = [
  "Destination",
  "Notes",
  "Decisions so far",
  "Not yet specified",
  "Out of scope",
] as const;
export type MapSection = (typeof MAP_SECTIONS)[number];

const isSectionEnd = (line: string): boolean => /^#{1,2} /.test(line);

/** Line indexes of `## <section>` headings, matched exactly (trailing spaces ignored). */
function headings(lines: readonly string[], section: MapSection): number[] {
  const want = `## ${section}`;
  return lines.flatMap((line, index) => (line.trimEnd() === want ? [index] : []));
}

/**
 * `map` with `line` appended as the last item under `## <section>`, keeping
 * one blank line before the next heading; everything else is kept verbatim.
 * Returns why not when the heading is missing or appears more than once.
 */
export function appendIndexLine(
  map: string,
  section: MapSection,
  line: string,
): { text: string } | { why: string } {
  const lines = map.split("\n");
  const found = headings(lines, section);
  const [at] = found;
  if (at === undefined) return { why: `no "## ${section}" heading` };
  if (found.length > 1) return { why: `"## ${section}" appears ${String(found.length)} times` };
  const next = lines.findIndex((text, index) => index > at && isSectionEnd(text));
  const end = next === -1 ? lines.length : next;
  const body = lines.slice(at + 1, end);
  while (body.length > 0 && (body.at(-1) ?? "").trim() === "") body.pop();
  if (body.length === 0) body.push("");
  const tail = lines.slice(end);
  const kept = [...lines.slice(0, at + 1), ...body, line];
  const text = tail.length === 0 ? `${kept.join("\n")}\n` : [...kept, "", ...tail].join("\n");
  return { text };
}

/**
 * Why `map` must not be written, or undefined when it is valid: it ends with
 * a newline and no structured heading appears twice.
 */
export function invalidMap(map: string): string | undefined {
  if (!map.endsWith("\n")) return "map.md must end with a newline";
  const lines = map.split("\n");
  for (const section of MAP_SECTIONS) {
    if (headings(lines, section).length > 1) return `"## ${section}" appears more than once`;
  }
  return undefined;
}

/**
 * `map` without the one index line under `## <section>` that `matches`,
 * undoing `appendIndexLine`: when the line sat between blank lines, one of
 * them goes too. Everything else is kept verbatim. Returns the new text and
 * the removed line, or why not when the
 * heading is missing or repeated, or not exactly one line matches.
 */
export function removeIndexLine(
  map: string,
  section: MapSection,
  matches: (line: string) => boolean,
): { text: string; line: string } | { why: string } {
  const lines = map.split("\n");
  const found = headings(lines, section);
  const [at] = found;
  if (at === undefined) return { why: `no "## ${section}" heading` };
  if (found.length > 1) return { why: `"## ${section}" appears ${String(found.length)} times` };
  const next = lines.findIndex((text, index) => index > at && isSectionEnd(text));
  const end = next === -1 ? lines.length : next;
  const hits: number[] = [];
  for (let index = at + 1; index < end; index++) {
    if (matches(lines[index] ?? "")) hits.push(index);
  }
  const [hit] = hits;
  if (hit === undefined) return { why: `no matching line under "## ${section}"` };
  if (hits.length > 1) {
    return { why: `${String(hits.length)} matching lines under "## ${section}"` };
  }
  const blank = (index: number): boolean => (lines[index] ?? "x").trim() === "";
  const from = blank(hit - 1) && (hit + 1 === lines.length || blank(hit + 1)) ? hit - 1 : hit;
  return {
    text: [...lines.slice(0, from), ...lines.slice(hit + 1)].join("\n"),
    line: lines[hit] ?? "",
  };
}
