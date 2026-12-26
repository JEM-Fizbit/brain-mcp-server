// Separate Node process. Input comes from stdin, never from a path or URL.
import { Defuddle } from "defuddle/node";
import { parseHTML } from "linkedom";
import { DomUtils, parseDocument } from "htmlparser2";

async function extract() {
  if (!process.permission || process.permission.has("net")) throw Error();
  console.warn = console.error = console.log = () => {};
  let attempts = 0;
  globalThis.fetch = async () => { attempts++; throw Error(); };
  const input: Buffer[] = [];
  for await (const part of process.stdin) input.push(part);
  const { html, url } = JSON.parse(Buffer.concat(input).toString("utf8"));
  // Capture the actual source slices before the DOM or Markdown conversion
  // changes header IDs, spans, whitespace or character references.
  const source = parseDocument(html, { withStartIndices: true, withEndIndices: true });
  const originals = DomUtils.getElementsByTagName("table", source.children, true);
  const tables = originals.map(({ startIndex, endIndex }) => {
    if (startIndex === null || endIndex === null) throw Error();
    const raw = html.slice(startIndex, endIndex + 1);
    if (!/^<table[\s>]/i.test(raw) || !/<\/table\s*>$/i.test(raw)) throw Error();
    return { offset: startIndex, html: raw };
  });
  const { document } = parseHTML(html);
  if (document.querySelectorAll("table").length !== tables.length) throw Error();
  Object.assign(document, { URL: url });
  if (!document.styleSheets) Object.assign(document, { styleSheets: [] });
  if (!document.defaultView) throw Error();
  if (!document.defaultView.getComputedStyle) Object.assign(document.defaultView, {
    getComputedStyle: () => ({ display: "" })
  });
  const result = await Defuddle(document, url, {
    markdown: true, useAsync: false, fetch: globalThis.fetch,
    removeExactSelectors: false, removePartialSelectors: false, removeLowScoring: false
  });
  if (attempts || !result.content.trim()) throw Error();
  process.stdout.write(JSON.stringify({
    markdown: result.content, original_tables: tables,
    metadata_candidates: { title: result.title, author: result.author, site: result.site, published: result.published }
  }));
}
extract().catch(() => { process.exitCode = 1; });
