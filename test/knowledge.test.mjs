import test from "node:test";
import assert from "node:assert/strict";
import { formatSearchResults } from "../dist/tools/status.js";

const hit = line => ({ filename: "minutes.md", lineNumber: 2, mechanism: "keyword", score: 1, line });
test("distinguish a plain answer, clipped digit, capped results and no match", () => {
  const visible = "a".repeat(4999) + "2";
  const search = (rows, cap = 50) => formatSearchResults(rows, "seats", "brain", cap);
  assert.doesNotMatch(search([hit(visible)]), /trimmed|brain_read_file/);
  assert.match(search([hit(visible + "3")]), /1 line trimmed.*brain_read_file/);
  assert.match(search([hit("23 seats")], 1), /limit reached.*brain_read_file/);
  assert.match(search([]), /absence.*destination.*originals/);
  assert.match(search(Array(35).fill(hit(visible))), /total size.*brain_read_file/);
});

import { traceClaims } from "../dist/tools/claims.js";
test("claim cycles stop, missing roots are visible and ambiguous IDs refuse", () => {
  const run = content => traceClaims([{name:"brief.md", revision:null, content}],["a"]);
  assert.equal(run("[claim:a] [uses:b]\n[claim:b] [uses:a]").review.length,2);
  assert.deepEqual(run("[claim:b] [uses:a]").unresolved_ids,["a"]);
  for (const text of ["[claim:a]\n[claim:a]","[claim:a] [uses:","[uses:a]"])
    assert.ok(run(text).error);
});

import { previewHtml } from "../dist/ingestion/html-preview.js";
test("offline preview ignores scripts and distinguishes table assignments lost in Markdown", async () => {
  const page = id => '<html><body><article><script>throw Error("EXECUTED")</script><p>Payment remains conditional.</p><table><tr><th id="x">X</th><th id="y">Y</th></tr><tr><td headers="'+id+'">18</td></tr></table></article></body></html>';
  const x = await previewHtml(page("x"),"https://x.com/example/status/123");
  const y = await previewHtml(page("y"));
  assert.equal(x.status,"preview");
  assert.equal(y.status,"preview");
  assert.doesNotMatch(x.markdown,/EXECUTED/);
  assert.match(x.original_tables[0].html,/headers="x"/);
  assert.match(y.original_tables[0].html,/headers="y"/);
  assert.notEqual(x.original_sha256,y.original_sha256);
  assert.equal((await previewHtml("a".repeat(1024*1024+1))).status,"inspect_original");
  assert.equal((await previewHtml("<html><body><table><tr><td>broken")).status,"inspect_original");
});

test("a reverse-ordered chain returns every dependent exactly once", () => {
  const pages = ["[claim:c] [uses:b]", "[claim:b] [uses:a]", "[claim:a]"].map((content, i) =>
    ({name:i + ".md", revision:null, content}));
  for (const order of [pages, [...pages].reverse()]) {
    assert.deepEqual(traceClaims(order, ["a"]).review.map(row => row.id).sort(), ["a","b","c"]);
  }
});
