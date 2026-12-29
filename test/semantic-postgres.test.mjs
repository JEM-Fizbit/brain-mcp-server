import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import pg from 'pg';
import { FakeEmbeddingProvider } from './semantic-fake-provider.mjs';

const url = process.env.BRAIN_SEMANTIC_TEST_DATABASE_URL;
const dist = new URL('../dist/', import.meta.url);
const { PostgresRevisionStore } = await import(new URL('sync/postgres-revision-store.js', dist));
const { PgSemanticIndex } = await import(new URL('semantic/store.js', dist));
const { semanticConfig } = await import(new URL('semantic/config.js', dist));
const sha = text => createHash('sha256').update(text).digest('hex');

test('pgvector index embeds live knowledge, hydrates current text and never shows stale or deleted rows', async t => {
  if (!url) { t.skip('set BRAIN_SEMANTIC_TEST_DATABASE_URL to a disposable pgvector database'); return; }
  const admin = new pg.Pool({ connectionString: url, max: 1 });
  const schema = await admin.query("select to_regclass('brain.semantic_chunks') as t");
  if (!schema.rows[0].t) {
    // A vanilla cluster lacks Supabase's API roles, which the migrations revoke from.
    await admin.query("do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; end $$");
    for (const name of (await fs.readdir(new URL('../db/migrations/', import.meta.url))).filter(x => x.endsWith('.sql')).sort()) {
      await admin.query(await fs.readFile(new URL(`../db/migrations/${name}`, import.meta.url), 'utf8'));
    }
  }
  await admin.end();
  const pool = new pg.Pool({ connectionString: url, max: 3 });
  t.after(() => pool.end());
  const brainId = `semantic-${randomUUID().slice(0, 8)}`;
  await pool.query("insert into brain.brains (id, type, template_used, integration_mode) values ($1, 'personal', 'personal', 'vertical')", [brainId]);
  const store = new PostgresRevisionStore(pool);
  const write = (filename, content, baseRevisionId = null) =>
    store.proposeRevision({ brainId, filename, baseRevisionId, content, origin: 'hosted_mcp' });
  const work = await write('03_work_style.md', '# Work style\n\nIntro line.\n\n## Frustrations & Pet Peeves\n\n- Slow decisions and vague answers.\n');
  const personal = await write('08_personal.md', '# Personal\n\n## Food\n\n- Favourites: soup and bread.\n');
  await write('LOG.md', '# Log\n\nAnnoyances logged here are operational, not knowledge.\n');
  await write('archive/old.md', '# Old\n\nArchived frustrations.\n');
  const addSource = async (category, text) => {
    const source = await pool.query("insert into brain.sources (brain_id, category, label) values ($1, $2, $3) returning id", [brainId, category, `${category}-note`]);
    const artifact = await pool.query("insert into brain.source_artifacts (source_id, artifact_kind, external_id) values ($1, 'markdown_conversion', $2) returning id", [source.rows[0].id, `${category}/note.md`]);
    await pool.query("insert into brain.source_artifact_text (artifact_id, text_format, content, content_sha256) values ($1, 'markdown', $2, $3)", [artifact.rows[0].id, text, sha(text)]);
  };
  await addSource('research', '# Retrieval notes\n\nEmbedding search finds meaning, not just words.\n');
  await addSource('personal', '# Private\n\nFluent languages and other private matters.\n');

  const provider = new FakeEmbeddingProvider();
  const index = new PgSemanticIndex(pool, provider, { ...semanticConfig({}), model: provider.model });

  // A previous layout's rows keep serving until the current layout is complete.
  const legacyKey = `${provider.model}`;
  const legacyText = '# Legacy\n\nOld layout row about annoyances.\n';
  const legacy = await write('legacy.md', legacyText);
  await pool.query(`insert into brain.semantic_chunks (brain_id, scope, document_key, document_sha256, chunk_ordinal, heading, char_start, char_end, model, embedding)
    values ($1, 'brain', 'legacy.md', $2, 1, 'Legacy', 0, $3, $4, $5::extensions.vector)`,
    [brainId, sha(legacyText), legacyText.length, legacyKey, `[${(await provider.embed(['annoyances'])).vectors[0].join(',')}]`]);
  assert.equal(await index.servingKey(brainId), legacyKey);
  const partial = await index.reconcile(brainId, { maxDocuments: 1 });
  assert.equal(partial.complete, false);
  assert.equal(await index.servingKey(brainId), legacyKey, 'a half-built layout is never served');
  assert.equal((await index.search(brainId, 'annoyances', { topK: 3, scopes: ['brain'] }))[0].filename, 'legacy.md');
  await store.proposeDeletion({ brainId, filename: 'legacy.md', baseRevisionId: legacy.head.revisionId, origin: 'hosted_mcp' });

  const first = await index.reconcile(brainId);
  assert.equal(first.complete, true);
  assert.equal(first.retiredRows, 1, 'the earlier layout is retired once the current one is complete');
  assert.equal(await index.servingKey(brainId), index.indexKey);
  assert.equal(partial.embeddedDocuments + first.embeddedDocuments, 3, 'two knowledge files and one non-personal source');
  assert.equal(first.failed, 0);
  const inputsAfterFirst = provider.inputs;
  const second = await index.reconcile(brainId);
  assert.equal(second.embeddedDocuments, 0, 'unchanged documents are not re-embedded');
  assert.equal(provider.inputs - inputsAfterFirst, 0);

  const [hit] = await index.search(brainId, 'what annoys me at work', { topK: 3, scopes: ['brain'] });
  assert.equal(hit.filename, '03_work_style.md');
  assert.equal(hit.heading, 'Work style > Frustrations & Pet Peeves');
  assert.equal(hit.lineNumber, 7, 'points at the matching passage, not the section heading');
  assert.match(hit.text, /Slow decisions/);
  const all = await index.search(brainId, 'annoyances', { topK: 10, scopes: ['brain', 'sources'] });
  assert.ok(!all.some(h => h.filename === 'LOG.md' || h.filename.startsWith('archive/')), 'operational and archive files are not indexed');

  const sources = await index.search(brainId, 'semantic retrieval', { topK: 5, scopes: ['sources'] });
  assert.equal(sources[0].filename, 'sources/research/note.md');
  assert.ok(!(await index.search(brainId, 'fluent tongues', { topK: 10, scopes: ['sources'] })).some(h => /private/i.test(h.text)), 'excluded categories are never embedded');

  await write('08_personal.md', '# Personal\n\n## Food\n\n- Favourites: noodles.\n', personal.head.revisionId);
  assert.ok(!(await index.search(brainId, 'favourite dishes', { topK: 5, scopes: ['brain'] })).some(h => h.filename === '08_personal.md'),
    'a row whose document changed is dropped until re-embedded');
  const third = await index.reconcile(brainId);
  assert.equal(third.embeddedDocuments, 1);
  const [food] = await index.search(brainId, 'favourite dishes', { topK: 1, scopes: ['brain'] });
  assert.equal(food.filename, '08_personal.md');
  assert.match(food.text, /noodles/);

  await store.proposeDeletion({ brainId, filename: '03_work_style.md', baseRevisionId: work.head.revisionId, origin: 'hosted_mcp' });
  assert.ok(!(await index.search(brainId, 'annoyances', { topK: 5, scopes: ['brain'] })).some(h => h.filename === '03_work_style.md'));
  const fourth = await index.reconcile(brainId);
  assert.equal(fourth.removedDocuments, 1);
  const status = await index.status(brainId);
  assert.deepEqual([status.documents, status.indexed, status.stale], [2, 2, 0]);

  // An unheaded document (like a converted PDF) is one section; far-apart matches stay separate, short results.
  const filler = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} ` + Array.from({ length: 40 }, (_, j) => `word${i}x${j}`).join(' ')).join('\n\n');
  await write('notes.md', `Opening: soup and bread are the favourites.\n\n${filler}\n\nClosing: noodles are eaten weekly.\n`);
  await index.reconcile(brainId);
  const notes = (await index.search(brainId, 'favourite dishes', { topK: 20, scopes: ['brain'] })).filter(h => h.filename === 'notes.md');
  const opening = notes.find(h => /Opening/.test(h.text));
  const closing = notes.find(h => /Closing/.test(h.text));
  assert.ok(opening && closing && opening !== closing, 'distant matches are separate results');
  for (const hit of notes) assert.ok(hit.passages <= 4 && !(/Opening/.test(hit.text) && /Closing/.test(hit.text)));

  // An omitted-scope search rechecks the live catalogue even before reconciliation.
  const { PostgresSourceMetadataStore } = await import(new URL('sources/postgres-source-store.js', dist));
  const originals = new PostgresSourceMetadataStore(pool);
  const excluded = ['personal'];
  const keywords = () => originals.searchArtifactText(brainId, 'retrieval', 10, excluded);
  const semantic = () => index.search(brainId, 'retrieval', { topK: 5, scopes: ['sources'], discoveryExclusions: excluded });
  assert.deepEqual(await keywords(), [], 'pending');
  assert.deepEqual(await semantic(), []);
  await pool.query("update brain.sources set status='processed', source_date='2020-01-01' where brain_id=$1", [brainId]);
  assert.equal((await keywords())[0].sourceDate, '2020-01-01');
  assert.deepEqual((await semantic()).map(h=>h.sourceDate), ['2020-01-01']);
  assert.deepEqual(await originals.searchArtifactText(brainId, 'private', 10, excluded), []);
  assert.equal((await originals.searchArtifactText(brainId, 'private', 10)).length, 2);
  await write('sources/personal/example.md', 'hiddenexample');
  await index.reconcile(brainId);
  assert.deepEqual(await store.searchFiles(brainId,'hiddenexample',{excludeCompanions:true}), []);
  assert.equal((await store.searchFiles(brainId,'hiddenexample')).length, 1);
  assert(!(await index.search(brainId,'hiddenexample',{scopes:['brain'],topK:20,discoveryExclusions:excluded})).some(h=>h.filename.startsWith('sources/')));
  const change = clause => pool.query('update brain.source_artifacts a set '+clause+
    " from brain.sources s where s.id=a.source_id and s.brain_id=$1 and s.category='research'",[brainId]);
  for (const [category, path] of [['working','other/working-copy.md'],['archive','other/history.md'],
      ['research','research/LOG.md'],['research','research/Journal.md'],['research','working/copy.md']]) {
    await pool.query("update brain.sources set category=$2 where brain_id=$1 and label='research-note'",[brainId,category]);
    await pool.query("update brain.source_artifacts a set external_id=$2 from brain.sources s where s.id=a.source_id and s.brain_id=$1 and s.label='research-note'", [brainId,path]);
    await index.reconcile(brainId);
    assert.equal((await originals.searchArtifactText(brainId,'retrieval',10)).length,1);
    assert.deepEqual(await keywords(), [], path);
    assert.deepEqual(await semantic(), [], path);
  }
  await change("external_id='research/note.md'");
  await index.reconcile(brainId);
  assert.equal((await semantic()).length,1);
  await change("external_id='research/new.md'");
  assert.deepEqual(await semantic(), [], 'moved since indexing');
  await change("external_id='research/note.md', retention_status='deleted'");
  assert.deepEqual(await keywords(), []);
  assert.deepEqual(await semantic(), []);
  await change("retention_status='active'");
  await pool.query(`insert into brain.source_artifacts (source_id,artifact_kind,external_id,retention_status)
    select id,'markdown_conversion','research/note.md','snapshot' from brain.sources
    where brain_id=$1 and category='research'`, [brainId]);
  assert.equal((await keywords()).length, 1);
  assert.equal((await semantic()).length, 1);
  await addSource('research','duplicate path');
  assert.deepEqual(await keywords(), []);
  assert.deepEqual(await semantic(), []);
});
