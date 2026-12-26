#!/usr/bin/env node
// Read a selected original through stdin, with no URL, file or credential in argv.
import { previewHtml } from "../dist/ingestion/html-preview.js";
import { sha256 } from "../dist/ingestion/local.js";

async function main() {
  let size = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 1024 * 1024) throw Error();
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const html = new TextDecoder("utf-8", {fatal:true, ignoreBOM:true}).decode(bytes);
  const result = await previewHtml(html);
  if (result.original_sha256 !== sha256(bytes)) throw Error();
  process.stdout.write(JSON.stringify(result) + "\n");
  if (result.status !== "preview") process.exitCode = 1;
}
main().catch(() => {
  console.error("Preview unavailable. Inspect the original file. Expected UTF-8 HTML up to 1 MiB.");
  process.exitCode = 1;
});
