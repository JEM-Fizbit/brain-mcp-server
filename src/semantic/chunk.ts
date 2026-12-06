import { createHash } from "node:crypto";

/**
 * Passage layout version. Bump when chunking or embedding input changes: the
 * new layout is built alongside the old one and served only once complete.
 */
export const PASSAGE_LAYOUT = "passages-v2";
/** Small neighbouring passages in one section are merged up to this size. */
export const MIN_PASSAGE_CHARS = 160;
/** Longer passages are split at line boundaries. */
export const MAX_PASSAGE_CHARS = 1200;

export interface TextChunk {
  ordinal: number;
  /** Heading path at the passage, e.g. "Profile > Food". */
  heading: string | null;
  start: number;
  end: number;
  /** Embedding-only context such as a table's header row; never stored. */
  context: string | null;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const LIST_ITEM = /^ ?(?:[-*+]|\d+[.)])\s/;
const TABLE_ROW = /^\s*\|/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}/;

export function isHeadingOnly(text: string): boolean {
  return !text.split("\n").some((line) => line.trim() && !HEADING.test(line));
}

interface Unit { start: number; end: number; heading: string | null; context: string | null; table: boolean }

/** Paragraphs, top-level list items (with sub-items) and table rows, as offsets into the document. */
function passageUnits(content: string): Unit[] {
  const units: Unit[] = [];
  const headings: string[] = [];
  let heading: string | null = null;
  let current: Unit | null = null;
  let tableHeader: string | null = null;
  let tableRows = 0;
  let offset = 0;
  for (const line of content.split("\n")) {
    const start = offset;
    const end = offset + line.length;
    offset = end + 1;
    if (!line.trim()) { current = null; tableRows = 0; continue; }
    const match = line.match(HEADING);
    if (match) {
      current = null;
      tableRows = 0;
      headings.splice(match[1].length - 1);
      headings[match[1].length - 1] = match[2].trim();
      heading = headings.filter(Boolean).join(" > ") || null;
      continue;
    }
    if (TABLE_ROW.test(line)) {
      current = null;
      tableRows += 1;
      if (tableRows === 1) { tableHeader = line.trim(); continue; }
      if (tableRows === 2 && TABLE_RULE.test(line)) continue;
      units.push({ start, end, heading, context: tableHeader, table: true });
      continue;
    }
    tableRows = 0;
    if (LIST_ITEM.test(line) || !current) {
      current = { start, end, heading, context: null, table: false };
      units.push(current);
      continue;
    }
    current.end = end;
  }
  return units;
}

/** Split [start, end) at line boundaries so no piece exceeds maxChars. */
function splitLong(content: string, unit: Unit, maxChars: number): Unit[] {
  if (unit.end - unit.start <= maxChars) return [unit];
  const pieces: Unit[] = [];
  let start = unit.start;
  while (unit.end - start > maxChars) {
    const window = content.slice(start, start + maxChars);
    const cut = window.lastIndexOf("\n");
    const end = cut > maxChars / 4 ? start + cut : start + maxChars;
    pieces.push({ ...unit, start, end });
    start = end;
    while (start < unit.end && /\s/.test(content[start])) start += 1;
  }
  if (start < unit.end) pieces.push({ ...unit, start, end: unit.end });
  return pieces;
}

/**
 * Passage chunks: each is one answerable unit (with tiny neighbours in the same
 * section merged), so retrieval returns what is relevant without a second pass.
 */
export function chunkPassages(
  content: string, options: { minChars?: number; maxChars?: number } = {},
): TextChunk[] {
  const minChars = options.minChars ?? MIN_PASSAGE_CHARS;
  const maxChars = options.maxChars ?? MAX_PASSAGE_CHARS;
  const merged: Unit[] = [];
  for (const unit of passageUnits(content).flatMap((unit) => splitLong(content, unit, maxChars))) {
    const last = merged.at(-1);
    if (last && last.heading === unit.heading && last.table === unit.table && last.context === unit.context &&
        last.end - last.start < minChars && unit.end - last.start <= maxChars) {
      last.end = unit.end;
    } else {
      merged.push({ ...unit });
    }
  }
  return merged
    .filter((unit) => content.slice(unit.start, unit.end).trim())
    .map((unit, index) => ({ ordinal: index + 1, heading: unit.heading, start: unit.start, end: unit.end, context: unit.context }));
}

/** Text sent to the provider: file, heading path and table header give each passage its context. */
export function embeddingInput(documentKey: string, chunk: TextChunk, content: string): string {
  return [documentKey, chunk.heading, chunk.context, content.slice(chunk.start, chunk.end).trim()]
    .filter(Boolean).join("\n");
}

export function lineNumberAt(content: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < content.length; index += 1) {
    if (content.charCodeAt(index) === 10) line += 1;
  }
  return line;
}
