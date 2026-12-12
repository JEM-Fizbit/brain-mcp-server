import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkPassages, embeddingInput, isHeadingOnly, lineNumberAt } from '../dist/semantic/chunk.js';
import { fuseResults, withSemanticRecall } from '../dist/semantic/hybrid.js';
import { OpenAIEmbeddingProvider, EmbeddingProviderError } from '../dist/semantic/provider.js';
import { semanticIndexAvailable } from '../dist/semantic/config.js';
import { activeSemantic, setEmbeddingProviderForTests } from '../dist/semantic/active.js';
import { PgSemanticIndex } from '../dist/semantic/store.js';
import { semanticConfig } from '../dist/semantic/config.js';
import { FakeEmbeddingProvider } from './semantic-fake-provider.mjs';

test('passages are answerable units with heading paths, table headers and exact offsets', () => {
  const content = [
    '# Profile', 'Intro paragraph that is long enough to stand alone as its own passage of text here, with more words to pass the minimum size.', '',
    '## Food', '- Dumplings.', '- Noodles.', '', '### Detail', '- ' + 'x'.repeat(200), '  - nested sub point', '',
    '| Topic | Note |', '|---|---|', '| Peeves | slow decisions |', '| Food | noodles |',
  ].join('\n');
  const chunks = chunkPassages(content);
  const view = chunks.map(c => [c.heading, content.slice(c.start, c.end), c.context]);
  assert.deepEqual(view[0], ['Profile', content.split('\n')[1], null]);
  assert.deepEqual(view[1], ['Profile > Food', '- Dumplings.\n- Noodles.', null], 'tiny neighbours in one section merge');
  assert.equal(view[2][0], 'Profile > Food > Detail');
  assert.match(view[2][1], /nested sub point$/, 'sub-items stay with their item');
  assert.deepEqual(view[3], ['Profile > Food > Detail', '| Peeves | slow decisions |\n| Food | noodles |', '| Topic | Note |']);
  assert.deepEqual(chunks.map(c => c.ordinal), chunks.map((_, i) => i + 1));
  assert.equal(lineNumberAt(content, chunks[1].start), 5);
  assert.match(embeddingInput('people/example.md', chunks[3], content), /^people\/example\.md\nProfile > Food > Detail\n\| Topic \| Note \|\n\| Peeves/);
});

test('long passages split at line boundaries; headings alone are not passages', () => {
  const long = Array.from({ length: 30 }, (_, i) => `line ${i} ${'y'.repeat(40)}`).join('\n');
  const chunks = chunkPassages(long, { maxChars: 400 });
  assert.ok(chunks.length >= 3);
  for (const chunk of chunks) {
    assert.ok(chunk.end - chunk.start <= 400);
    assert.match(long.slice(chunk.start, chunk.end), /^line \d+/);
  }
  assert.deepEqual(chunkPassages('# Title\n\n## Sub\n'), []);
  assert.deepEqual(chunkPassages('\n\n   \n'), []);
  assert.equal(isHeadingOnly('# Title\n\n## Sub'), true);
  assert.equal(isHeadingOnly('# Title\nbody'), false);
});

test('fusion boosts lines found by both mechanisms and keeps semantic-only hits', () => {
  const keyword = [
    { filename: 'a.md', lineNumber: 1, line: 'alpha', score: 9, scope: 'brain', mechanism: 'fts' },
    { filename: 'b.md', lineNumber: 4, line: 'beta', score: 8, scope: 'brain', mechanism: 'fts' },
  ];
  const semantic = [
    { filename: 'b.md', lineNumber: 4, heading: 'B', text: 'beta', scope: 'brain', score: 0.9 },
    { filename: 'c.md', lineNumber: 2, heading: null, text: 'gamma\n  text', scope: 'sources', score: 0.8 },
  ];
  const fused = fuseResults(keyword, semantic, 10);
  assert.deepEqual(fused.map(r => `${r.filename}:${r.lineNumber}`), ['b.md:4', 'a.md:1', 'c.md:2']);
  assert.equal(fused[0].mechanism, 'fts');
  assert.equal(fused[2].mechanism, 'semantic');
  assert.equal(fused[2].line, 'gamma text');
  assert.equal(fuseResults(keyword, semantic, 1).length, 1);
});

function fakeFetch(script) {
  const calls = [];
  const impl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, auth: init.headers.authorization });
    const step = script(calls.length, body);
    if (step instanceof Error) throw step;
    return new Response(JSON.stringify(step.body ?? {}), { status: step.status ?? 200 });
  };
  return { impl, calls };
}
const ok = (body, dims = 3) => ({ body: { data: body.input.map((_, index) => ({ index, embedding: new Array(dims).fill(index) })), usage: { total_tokens: body.input.length } } });

test('provider batches inputs, sends dimensions and reorders by index', async () => {
  const { impl, calls } = fakeFetch((_, body) => {
    const response = ok(body);
    response.body.data.reverse();
    return response;
  });
  const provider = new OpenAIEmbeddingProvider('text-embedding-3-large', 3, 'test-key', 'https://example.invalid/v1/embeddings', impl);
  const result = await provider.embed(Array.from({ length: 300 }, (_, i) => `input ${i}`));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.input.length, 256);
  assert.equal(calls[0].body.dimensions, 3);
  assert.equal(calls[0].body.model, 'text-embedding-3-large');
  assert.equal(calls[0].auth, 'Bearer test-key');
  assert.equal(result.vectors.length, 300);
  assert.deepEqual(result.vectors[1], [1, 1, 1]);
  assert.equal(result.tokens, 300);
});

test('provider retries a rate limit, then fails without echoing the response body', async () => {
  const retried = fakeFetch((n, body) => n === 1 ? { status: 429, body: { error: 'slow down' } } : ok(body));
  const provider = new OpenAIEmbeddingProvider('m', 3, 'k', 'https://example.invalid', retried.impl);
  assert.equal((await provider.embed(['one'])).vectors.length, 1);
  assert.equal(retried.calls.length, 2);

  const refused = fakeFetch(() => ({ status: 400, body: { error: { message: 'secret input text echoed' } } }));
  const failing = new OpenAIEmbeddingProvider('m', 3, 'k', 'https://example.invalid', refused.impl);
  await assert.rejects(failing.embed(['secret input text']), (error) => {
    assert.ok(error instanceof EmbeddingProviderError);
    assert.equal(error.message, 'embedding_provider_http_400');
    assert.doesNotMatch(error.message, /secret/);
    return true;
  });
  assert.equal(refused.calls.length, 1);
});

test('provider rejects a response with the wrong dimensions', async () => {
  const { impl } = fakeFetch((_, body) => ok(body, 2));
  const provider = new OpenAIEmbeddingProvider('m', 3, 'k', 'https://example.invalid', impl);
  await assert.rejects(provider.embed(['one']), /embedding_provider_malformed_response/);
});

test('simultaneous identical queries share one embedding; failures can retry and different text stays distinct', async () => {
  let calls = 0, release;
  const provider = { model: 'fixture', dims: 3, embed: () => {
    calls++;
    return new Promise(resolve => { release = () => resolve({ vectors: [[1, 2, 3]], tokens: 1 }); });
  } };
  const index = new PgSemanticIndex({}, provider, semanticConfig({}));
  const first = index.embedQuery('same query'), second = index.embedQuery(' same query ');
  assert.equal(calls, 1);
  release();
  assert.deepEqual(await Promise.all([first, second]), [[1, 2, 3], [1, 2, 3]]);
  assert.deepEqual(await index.embedQuery('same query'), [1, 2, 3]);
  assert.equal(calls, 1);
  const different = index.embedQuery('Same query');
  assert.equal(calls, 2, 'no lossy case-folding or semantic approximation in the cache');
  release(); await different;
  provider.embed = async () => { calls++; throw new Error('temporary failure'); };
  await assert.rejects(index.embedQuery('retry query'), /temporary failure/);
  provider.embed = async () => { calls++; return { vectors: [[3, 2, 1]], tokens: 1 }; };
  assert.deepEqual(await index.embedQuery('retry query'), [3, 2, 1]);
  assert.equal(calls, 4, 'a failed request must not poison the cache');
});

test('batched semantic hydration keeps rank, skips stale/deleted revisions and respects visible files', async () => {
  const rows = [
    ['a.md', 'a', 'Alpha answer.', 'brain'],
    ['stale.md', 'old', 'Old answer.', 'brain'],
    ['deleted.md', 'deleted', 'Deleted answer.', 'brain'],
    ['hidden.md', 'hidden', 'Hidden answer.', 'brain'],
    ['sources/note.md#id', 's', 'Source answer.', 'sources'],
  ].map(([document_key, document_sha256, text, scope], i) => ({
    document_key, document_sha256, scope, source_artifact_id: scope === 'sources' ? 'id' : null,
    heading: null, char_start: 0, char_end: text.length, distance: i / 10,
  }));
  const queries = [];
  const pool = { query: async (sql, values) => {
    queries.push(values);
    if (sql.includes('from brain.semantic_chunks')) return { rows };
    if (sql.includes('from brain.brain_files')) {
      assert.deepEqual(values[1], ['a.md', 'stale.md', 'deleted.md']);
      return { rows: [{ filename: 'a.md', content: 'Alpha answer.', content_sha256: 'a' },
        { filename: 'stale.md', content: 'New answer.', content_sha256: 'new' }] };
    }
    return { rows: [{ artifact_id: 'id', content: 'Source answer.', content_sha256: 's' }] };
  } };
  const index = new PgSemanticIndex(pool, { model: 'fixture', dims: 3 }, semanticConfig({}));
  index.servingKey = async () => 'fixture';
  const hits = await index.search('selected-brain', 'question', {
    topK: 5, scopes: ['brain', 'sources'], vector: [1, 2, 3],
    visibleFiles: new Set(['a.md', 'stale.md', 'deleted.md']),
  });
  assert.deepEqual(hits.map(h => [h.filename, h.text]), [['a.md', 'Alpha answer.'], ['sources/note.md', 'Source answer.']]);
  assert.equal(queries.length, 3, 'one candidate query and one hydration query per scope');
  assert.ok(queries.every(values => values[0] === 'selected-brain'), 'every batch is Brain-bound');
});

test('semantic retrieval is off unless the deployment opts in for its own Brain', () => {
  const brain = { id: 'ai-brain-jem', storage_backend: 'postgres', storage_config: {} };
  const env = { BRAIN_REVISION_STORE: 'postgres', BRAIN_SEMANTIC_BACKEND: 'pgvector', BRAIN_ID: 'ai-brain-jem', BRAIN_REVISION_DATABASE_URL: 'postgres://x', OPENAI_API_KEY: 'k' };
  assert.equal(semanticIndexAvailable(brain, env), true);
  for (const key of Object.keys(env)) assert.equal(semanticIndexAvailable(brain, { ...env, [key]: undefined }), false, key);
  assert.equal(semanticIndexAvailable({ ...brain, id: 'ers-brain' }, env), false);
  assert.equal(semanticIndexAvailable({ ...brain, storage_backend: 'filesystem' }, env), false);
});

test('hybrid search degrades to keyword results with a visible notice when the provider fails', async (t) => {
  const keys = ['BRAIN_REVISION_STORE', 'BRAIN_SEMANTIC_BACKEND', 'BRAIN_ID', 'BRAIN_REVISION_DATABASE_URL', 'OPENAI_API_KEY'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, { BRAIN_REVISION_STORE: 'postgres', BRAIN_SEMANTIC_BACKEND: 'pgvector', BRAIN_ID: 'ai-brain-jem', BRAIN_REVISION_DATABASE_URL: 'postgres://nobody@127.0.0.1:1/none', OPENAI_API_KEY: 'unused' });
  const fake = new FakeEmbeddingProvider();
  fake.fail = true;
  setEmbeddingProviderForTests(fake);
  t.after(() => {
    setEmbeddingProviderForTests(null);
    for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
  });
  const brain = { id: 'ai-brain-jem', storage_backend: 'postgres', storage_config: {} };
  const keyword = [{ filename: 'a.md', lineNumber: 1, line: 'alpha', score: 1, scope: 'brain', mechanism: 'fts' }];
  const outcome = await withSemanticRecall(brain, 'what annoys the owner', keyword, { scope: 'brain', maxResults: 10 });
  assert.deepEqual(outcome.results, keyword);
  assert.match(outcome.notice, /Semantic results unavailable right now; showing keyword results only/);
  const off = await withSemanticRecall({ ...brain, id: 'ers-brain' }, 'x', keyword, { scope: 'brain', maxResults: 10 });
  assert.equal(off.notice, null);
});

test('hybrid retrieval overlaps both paths without changing fusion or swallowing keyword errors', async t => {
  const keys = ['BRAIN_REVISION_STORE', 'BRAIN_SEMANTIC_BACKEND', 'BRAIN_ID', 'BRAIN_REVISION_DATABASE_URL', 'OPENAI_API_KEY'];
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  Object.assign(process.env, { BRAIN_REVISION_STORE: 'postgres', BRAIN_SEMANTIC_BACKEND: 'pgvector', BRAIN_ID: 'ai-brain-jem', BRAIN_REVISION_DATABASE_URL: 'postgres://fixture@127.0.0.1:1/none', OPENAI_API_KEY: 'unused' });
  setEmbeddingProviderForTests(new FakeEmbeddingProvider());
  t.after(() => { setEmbeddingProviderForTests(null); for (const key of keys) {
    if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
  } });
  const brain = { id: 'ai-brain-jem', storage_backend: 'postgres', storage_config: {} };
  let releaseKeyword, semanticStarted = false;
  const keyword = new Promise(resolve => { releaseKeyword = resolve; });
  const hits = [{ filename: 'a.md', lineNumber: 2, heading: null, text: 'answer', scope: 'brain', score: 0.9 }];
  activeSemantic(brain).index.search = async () => { semanticStarted = true; return hits; };
  const outcome = withSemanticRecall(brain, 'question', keyword, { scope: 'brain', maxResults: 10 });
  assert.equal(semanticStarted, true, 'semantic retrieval starts while keyword retrieval is still pending');
  releaseKeyword([]);
  assert.deepEqual(await outcome, { results: fuseResults([], hits, 10), notice: null });
  await assert.rejects(withSemanticRecall(brain, 'question', Promise.reject(new Error('keyword unavailable')),
    { scope: 'brain', maxResults: 10 }), /keyword unavailable/);
});
