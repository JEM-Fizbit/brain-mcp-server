import type { EmbeddingProvider } from "./provider.js";
import type { SemanticHit } from "./store.js";

/**
 * Query-relevant excerpts for semantic hits. A matched chunk can hold several
 * passages (bullets, paragraphs, table rows) of which only some answer the
 * question. Each passage is scored against the query with the same embedding
 * model, and passages close to the best one are kept. Nothing is cut blindly:
 * short chunks, chunks with few passages, and chunks where most of the text
 * would survive are shown whole; headings and table headers stay with any
 * passage kept beneath them; a failed scoring call shows the whole chunk; and
 * every trim says how many passages it left out.
 */
export const EXCERPT_MIN_CHARS = 600;
export const EXCERPT_MIN_PASSAGES = 3;
/** Keep passages whose similarity is within this of the best passage. */
export const EXCERPT_MARGIN = 0.1;
/** If the kept passages already hold this share of the text, show it whole. */
export const EXCERPT_KEEP_WHOLE_RATIO = 0.75;
/** Upper bound on passages scored per search (one embeddings request). */
export const EXCERPT_MAX_PASSAGES = 200;

export interface PassageUnit {
  start: number;
  end: number;
  /** Headings and table headers: kept only alongside a kept passage they introduce. */
  context: boolean;
  section: number;
  table: number;
}

const HEADING = /^#{1,6}\s/;
const LIST_ITEM = /^ ?(?:[-*+]|\d+[.)])\s/;
const TABLE_ROW = /^\s*\|/;
const TABLE_RULE = /^\s*\|?\s*:?-{3,}/;

export function isHeadingOnly(text: string): boolean {
  return !text.split("\n").some((line) => line.trim() && !HEADING.test(line));
}

/** Split a chunk into passages: paragraphs, top-level list items (with their sub-items), table rows. */
export function passageUnits(text: string): PassageUnit[] {
  const units: PassageUnit[] = [];
  let current: PassageUnit | null = null;
  let groups = 0;
  let section = 0;
  let table = -1;
  let tableRows = 0;
  let offset = 0;
  for (const line of text.split("\n")) {
    const start = offset;
    const end = offset + line.length;
    offset = end + 1;
    if (!line.trim()) {
      current = null;
      tableRows = 0;
      continue;
    }
    if (HEADING.test(line)) {
      current = null;
      tableRows = 0;
      section = ++groups;
      units.push({ start, end, context: true, section, table: -1 });
      continue;
    }
    if (TABLE_ROW.test(line)) {
      current = null;
      if (tableRows === 0) table = ++groups;
      tableRows += 1;
      const header = tableRows === 1 || (tableRows === 2 && TABLE_RULE.test(line));
      units.push({ start, end, context: header, section, table });
      continue;
    }
    tableRows = 0;
    if (LIST_ITEM.test(line) || !current) {
      current = { start, end, context: false, section, table: -1 };
      units.push(current);
      continue;
    }
    current.end = end;
  }
  return units;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index];
    na += a[index] * a[index];
    nb += b[index] * b[index];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export async function excerptHits(
  provider: EmbeddingProvider, queryVector: number[], hits: SemanticHit[], options: { timeoutMs?: number } = {},
): Promise<SemanticHit[]> {
  const plans: Array<{ index: number; units: PassageUnit[]; passages: PassageUnit[]; inputs: string[] }> = [];
  let budget = EXCERPT_MAX_PASSAGES;
  hits.forEach((hit, index) => {
    if (hit.text.length <= EXCERPT_MIN_CHARS) return;
    const units = passageUnits(hit.text);
    const passages = units.filter((unit) => !unit.context);
    if (passages.length < EXCERPT_MIN_PASSAGES || passages.length > budget) return;
    budget -= passages.length;
    const headings = new Map(units.filter((unit) => unit.context && unit.table < 0)
      .map((unit) => [unit.section, hit.text.slice(unit.start, unit.end).replace(/^#+\s*/, "")]));
    const inputs = passages.map((unit) =>
      [headings.get(unit.section) ?? hit.heading, hit.text.slice(unit.start, unit.end).trim()].filter(Boolean).join("\n"));
    plans.push({ index, units, passages, inputs });
  });
  if (!plans.length) return hits;

  let vectors: number[][];
  try {
    vectors = (await provider.embed(plans.flatMap((plan) => plan.inputs), options)).vectors;
  } catch {
    return hits; // Scoring unavailable: show whole passages rather than guess.
  }

  const out = [...hits];
  let cursor = 0;
  for (const plan of plans) {
    const hit = hits[plan.index];
    const similarity = plan.passages.map(() => cosine(queryVector, vectors[cursor++]));
    const best = Math.max(...similarity);
    const kept = new Set(plan.passages.filter((_, index) => similarity[index] >= best - EXCERPT_MARGIN));
    const length = (units: Iterable<PassageUnit>) => [...units].reduce((sum, unit) => sum + unit.end - unit.start, 0);
    if (length(kept) / length(plan.passages) >= EXCERPT_KEEP_WHOLE_RATIO) continue;

    const keptSections = new Set([...kept].map((unit) => unit.section));
    const keptTables = new Set([...kept].map((unit) => unit.table));
    const show = plan.units.filter((unit) => kept.has(unit) ||
      (unit.context && (unit.table >= 0 ? keptTables.has(unit.table) : keptSections.has(unit.section))));
    const parts: string[] = [];
    let previous = -1;
    for (const unit of show) {
      const position = plan.units.indexOf(unit);
      if (previous >= 0 && position > previous + 1) parts.push("…");
      parts.push(hit.text.slice(unit.start, unit.end));
      previous = position;
    }
    out[plan.index] = {
      ...hit,
      text: parts.join("\n"),
      lineNumber: hit.lineNumber + (hit.text.slice(0, show[0].start).match(/\n/g)?.length ?? 0),
      omittedPassages: plan.passages.length - kept.size,
    };
  }
  return out;
}
