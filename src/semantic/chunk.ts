import { createHash } from "node:crypto";

export const MAX_CHUNK_CHARS = 1800;

export interface TextChunk {
  ordinal: number;
  heading: string | null;
  start: number;
  end: number;
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/**
 * Heading-aware chunks as character offsets into the document, so the index
 * never stores text: search slices the current content with these offsets.
 */
export function chunkMarkdown(content: string, maxChars = MAX_CHUNK_CHARS): TextChunk[] {
  const chunks: TextChunk[] = [];
  const headings: string[] = [];
  let start = -1;
  let end = 0;
  let heading: string | null = null;
  const flush = () => {
    if (start >= 0 && content.slice(start, end).trim()) {
      chunks.push({ ordinal: chunks.length + 1, heading, start, end });
    }
    start = -1;
  };
  let offset = 0;
  for (const line of content.split("\n")) {
    const lineEnd = offset + line.length;
    const match = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (match) {
      flush();
      headings.splice(match[1].length - 1);
      headings[match[1].length - 1] = match[2].trim();
    } else if (start >= 0 && lineEnd - start > maxChars) {
      flush();
    }
    if (start < 0) {
      start = offset;
      heading = headings.filter(Boolean).join(" > ") || null;
    }
    // Hard-split a single line longer than the budget.
    while (lineEnd - start > maxChars) {
      end = start + maxChars;
      flush();
      start = end;
    }
    end = lineEnd;
    offset = lineEnd + 1;
  }
  flush();
  return chunks;
}

/** Text sent to the provider: file and heading path give each chunk its context. */
export function embeddingInput(documentKey: string, chunk: TextChunk, content: string): string {
  return [documentKey, chunk.heading, content.slice(chunk.start, chunk.end).trim()]
    .filter(Boolean).join("\n");
}

export function lineNumberAt(content: string, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset && index < content.length; index += 1) {
    if (content.charCodeAt(index) === 10) line += 1;
  }
  return line;
}
