import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkMarkdown, embeddingInput, lineNumberAt } from '../dist/semantic/chunk.js';
import { fuseResults, withSemanticRecall } from '../dist/semantic/hybrid.js';
import { OpenAIEmbeddingProvider, EmbeddingProviderError } from '../dist/semantic/provider.js';
import { semanticIndexAvailable } from '../dist/semantic/config.js';
import { setEmbeddingProviderForTests } from '../dist/semantic/active.js';
import { FakeEmbeddingProvider } from './semantic-fake-provider.mjs';

test('chunker keeps exact offsets, heading paths and the size budget', () => {
  const content = '# Profile\nIntro line.\n\n## Food\nDumplings.\n\n### Detail\n' + 'x'.repeat(50) + '\n## Languages\nEnglish.\n';
  const chunks = chunkMarkdown(content, 40);
  assert.ok(chunks.length >= 4);
  for (const chunk of chunks) {
    assert.ok(chunk.end - chunk.start <= 40, `chunk ${chunk.ordinal} exceeds budget`);
    assert.ok(content.slice(chunk.start, chunk.end).trim());
  }
  assert.deepEqual(chunks.map(c => c.ordinal), chunks.map((_, i) => i + 1));
  const food = chunks.find(c => content.slice(c.start, c.end).includes('Dumplings'));
  assert.equal(food.heading, 'Profile > Food');
  const detail = chunks.find(c => content.slice(c.start, c.end).includes('xxx'));
  assert.equal(detail.heading, 'Profile > Food > Detail');
  const languages = chunks.find(c => content.slice(c.start, c.end).includes('English'));
  assert.equal(languages.heading, 'Profile > Languages');
  assert.equal(lineNumberAt(content, languages.start), content.slice(0, languages.start).split('\n').length);
  assert.match(embeddingInput('people/example.md', food, content), /^people\/example\.md\nProfile > Food\n## Food\nDumplings\.$/);
});

test('chunker hard-splits one very long line and skips blank documents', () => {
  const chunks = chunkMarkdown('y'.repeat(95), 40);
  assert.deepEqual(chunks.map(c => [c.start, c.end]), [[0, 40], [40, 80], [80, 95]]);
  assert.deepEqual(chunkMarkdown('\n\n   \n'), []);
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

const { passageUnits, excerptHits, isHeadingOnly } = await import('../dist/semantic/excerpt.js');
const filler = (words) => Array.from({ length: words }, (_, i) => `detail${i}x`).join(' ');
const hitFor = (text, lineNumber = 10) => ({ scope: 'brain', filename: 'w.md', chunkOrdinal: 1, heading: 'Work', lineNumber, text, score: 0.5 });

test('passages are paragraphs, top-level items with their sub-items, and table rows', () => {
  const text = '## Pet peeves\n- First item\n  - sub point\n- Second item\n\nA paragraph\nthat wraps.\n\n| a | b |\n|---|---|\n| 1 | 2 |';
  const units = passageUnits(text).map(u => [text.slice(u.start, u.end), u.context]);
  assert.deepEqual(units, [
    ['## Pet peeves', true], ['- First item\n  - sub point', false], ['- Second item', false],
    ['A paragraph\nthat wraps.', false], ['| a | b |', true], ['|---|---|', true], ['| 1 | 2 |', false],
  ]);
  assert.equal(isHeadingOnly('# Title\n\n## Sub'), true);
  assert.equal(isHeadingOnly('# Title\nbody'), false);
});

test('excerpts keep the passages that answer the query, their heading, and say what was left out', async () => {
  const text = [
    '# Work style', `Intro paragraph about routines ${filler(20)}.`, '',
    '## Frustrations', `- Frustrations with slow decisions annoy him ${filler(12)}`,
    `- Unreliability frustrations annoy him ${filler(12)}`, '',
    '## Food', `- Favourite meals and cuisine ${filler(25)}`, '',
    '## Languages', `- Speaks fluent English ${filler(25)}`, `- Other tongues ${filler(25)}`,
  ].join('\n');
  assert.ok(text.length > 600);
  const fake = new FakeEmbeddingProvider();
  const [query] = (await fake.embed(['what annoys and frustrates him'])).vectors;
  const [trimmed] = await excerptHits(fake, query, [hitFor(text)]);
  assert.match(trimmed.text, /^## Frustrations\n- Frustrations with slow decisions/);
  assert.match(trimmed.text, /Unreliability/);
  assert.doesNotMatch(trimmed.text, /Favourite meals|fluent English|Intro paragraph/);
  assert.equal(trimmed.omittedPassages, 4);
  assert.equal(trimmed.lineNumber, 10 + 3);
});

test('excerpts never cut short passages, mostly-relevant passages, or anything when scoring fails', async () => {
  const fake = new FakeEmbeddingProvider();
  const [query] = (await fake.embed(['what annoys him'])).vectors;
  const short = hitFor('## Frustrations\n- slow decisions\n- vague answers\n- other');
  assert.deepEqual(await excerptHits(fake, query, [short]), [short]);

  const allRelevant = hitFor(['## Frustrations', ...Array.from({ length: 6 }, (_, i) => `- annoys frustrates ${i} ${filler(15)}`)].join('\n'));
  assert.equal((await excerptHits(fake, query, [allRelevant]))[0].omittedPassages, undefined);

  const mixed = hitFor(['## Mixed', `- annoys frustrates ${filler(30)}`, `- food meals ${filler(30)}`, `- languages fluent ${filler(30)}`, `- cuisine dishes ${filler(30)}`].join('\n'));
  fake.fail = true;
  assert.deepEqual(await excerptHits(fake, query, [mixed]), [mixed]);
});

test('a kept table row keeps its table header', async () => {
  const fake = new FakeEmbeddingProvider();
  const [query] = (await fake.embed(['what annoys him'])).vectors;
  const text = ['| Topic | Note |', '|---|---|', `| Peeves | annoys frustrates ${filler(30)} |`, `| Food | meals cuisine ${filler(30)} |`, `| Speech | fluent languages ${filler(30)} |`, `| Eating | dishes food ${filler(30)} |`].join('\n');
  const [trimmed] = await excerptHits(fake, query, [hitFor(text)]);
  assert.match(trimmed.text, /^\| Topic \| Note \|\n\|---\|---\|\n\| Peeves/);
  assert.equal(trimmed.omittedPassages, 3);
});
