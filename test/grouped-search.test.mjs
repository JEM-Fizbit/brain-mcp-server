import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SearchSchema } from '../dist/schemas/tools.js';
import { discover, groupedSearchEnabled } from '../dist/semantic/discovery.js';
import { activeSemantic, setEmbeddingProviderForTests } from '../dist/semantic/active.js';
import { formatDiscovery } from '../dist/tools/status.js';
import { FakeEmbeddingProvider } from './semantic-fake-provider.mjs';

const brain = { id: 'selected', storage_backend: 'postgres' };
const env = { BRAIN_GROUPED_SEARCH_ID: brain.id, BRAIN_ID: brain.id, TRANSPORT: 'http',
  BRAIN_REVISION_STORE: 'postgres', BRAIN_SEMANTIC_BACKEND: 'pgvector',
  BRAIN_REVISION_DATABASE_URL: 'postgres://fixture@127.0.0.1:1/none', OPENAI_API_KEY: 'unused' };
const query = 'fixture';
const hit = (scope, n) => ({ scope, filename: scope === 'brain' ? 'review.md' : 'sources/report.md',
  sourceDate: '2001-02-03', lineNumber: n, line: 'fixture', score: 1, mechanism: 'exact_phrase' });

test('only opt-in HTTP owner, omitted scope, existing explicit scopes and cap', () => {
  assert.equal(SearchSchema.parse({query}).scope, undefined);
  assert.equal(SearchSchema.parse({query}).max_results, 50);
  for (const scope of ['brain','sources','all']) assert.equal(SearchSchema.parse({query,scope}).scope, scope);
  assert(groupedSearchEnabled(brain, env));
  for (const change of [{TRANSPORT:'stdio'}, {BRAIN_GROUPED_SEARCH_ID:''}, {BRAIN_ID:'other'},
    {BRAIN_SEMANTIC_BACKEND:''}, {BRAIN_REVISION_STORE:'file'}])
    assert(!groupedSearchEnabled(brain, {...env,...change}));
});

test('both lanes share a cap, preserve guidance, date the source and survive partial failure', async t => {
  const saved = {...process.env};
  Object.assign(process.env, env);
  setEmbeddingProviderForTests(new FakeEmbeddingProvider());
  t.after(() => {
    setEmbeddingProviderForTests(null);
    for (const k of Object.keys(env)) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  });
  const index = activeSemantic(brain).index;
  const weak = { scope: 'sources', filename:'sources/noise.md', score:0.31, lineNumber:1, text:'weak' };
  index.search = async (_,q,opts) => {
    assert(opts.discoveryExclusions.includes('personal'));
    return opts.scopes[0] === 'brain' ? [{...weak, filename:'possible.md',scope:'brain',score:0.3438}] : [weak];
  };
  const store = {async searchFiles(_,q,opts) {
    assert(opts.discoveryExclusions.includes('personal'));
    return Array.from({length:opts.maxResults}, (_,n)=>({...hit(opts.scope,n+1),line:'x'.repeat(5100)}));
  }};
  for (const cap of [1,2,10,50]) {
    const text = formatDiscovery(await discover(store,brain,query,cap,false),cap);
    assert.match(text,/review.md/);
    assert.doesNotMatch(text,/\[score=/);
    assert.equal(text.includes('source date 2001-02-03'),cap>1);
    assert((text.match(/\[rank=/g)||[]).length <= cap);
    assert(text.length <= 150000);
    assert.equal((text.match(/report.md/g)||[]).length,cap>1?1:0);
    assert.doesNotMatch(text,/noise.md/);
  }
  const run = async searchFiles => formatDiscovery(await discover({searchFiles},brain,query,1,false),1);
  const uncertain = await run(async()=>[]);
  assert.match(uncertain,/Weak Brain matches/);
  assert.match(uncertain,/possible.md/);
  assert.doesNotMatch(uncertain,/noise.md/);
  const single = await run(async(_,q,o)=>o.scope==='sources'?[hit('sources',1)]:[]);
  assert.match(single,/report.md/);
  assert.match(single,/Weak Brain matches omitted/);
  assert.doesNotMatch(single,/no qualifying matches/);
  index.search = async()=>[];
  const sourceOnly = await run(async(_,q,o)=>o.scope==='sources'?[hit('sources',1)]:[]);
  assert.match(sourceOnly,/report.md/);
  assert.match(sourceOnly,/Brain guidance — no qualifying matches/);
  index.search = async()=>{throw Error('provider')};
  const partial = await run(async(_,q,o)=>{if(o.scope==='sources') throw Error('outage'); return [hit('brain',1)]});
  assert.match(partial,/keyword results only/);
  assert.match(partial,/Supporting sources unavailable/);
  await assert.rejects(run(async()=>{throw Error('database')}),/database/);
});

import { PostgresSourceMetadataStore } from '../dist/sources/postgres-source-store.js';
import { formatSearchResults } from '../dist/tools/status.js';

test('discovery rotates eligible files before spending the line budget, explicit order is unchanged', async () => {
  const rows = ['first','second','third'].map((name,i)=>({
    source_id:name, source_label:name, display_path:name+'.md', source_date:'2020-03-01',
    content:i ? 'fixture' : Array.from({length:550},(_,j)=>'fixture '+j).join('\n'),
  }));
  const store = new PostgresSourceMetadataStore({query:async()=>({rows})});
  for (const cap of [10,50,500]) {
    const hits = await store.searchArtifactText('selected', query, cap, ['personal']);
    assert.equal(hits.length,cap);
    assert.deepEqual(hits.slice(0,4).map(h=>h.sourceId),['first','second','third','first']);
    assert.equal(hits[3].lineNumber,2);
    const explicit = await store.searchArtifactText('selected',query,cap);
    assert(explicit.every(h=>h.sourceId==='first'));
  }
});

test('grouped discovery protects guidance, exposes other files and distinct sections, and bounds long results', () => {
  const file = (id,n,line) => ({...hit('sources',n), filename:'sources/'+id+'.md', line});
  const files = ['one','two','three','four','five'];
  const passages = files.map(id=>file(id,1,'first '+id));
  const pool = [...passages, file('one',12,'first   one'),file('one',200,'exception much later'),
    {...file('six',100,'[Next section] additional evidence'),mechanism:'semantic'}];
  const run = (cap,guide,allowance,results=pool) => formatDiscovery({
    brain:{results:Array.from({length:guide},(_,i)=>({...hit('brain',i+1),line:cap===500?'y'.repeat(5100):'fixture'})),notice:null},
    sources:{results,notice:null,semanticFiles:new Set(files.map(id=>'sources/'+id+'.md'))},allowance
  },cap);
  const full = run(10,10,4);
  assert.match(full,/Brain guidance \(6\)/);
  assert.match(full,/Supporting sources \(4\)/);
  assert.match(full,/Additional source files \(2\)/);
  assert.match(full,/five.md:1 \(2001-02-03\)/);
  assert.match(full,/six.md:100 .*Next section/);
  assert.match(full,/one.md:200 .*more in this file/);
  assert.doesNotMatch(full,/\[score=|one.md:12:/);
  assert.equal((full.match(/\[rank=/g)||[]).length,10);
  const spare = run(10,1,9);
  assert.match(spare,/Supporting sources \(7\)/);
  assert.match(spare,/exception much later/);
  assert.doesNotMatch(spare,/one.md:12:/);
  assert.match(formatSearchResults(passages,query,'sources',5),/\[score=/);
  const long=Array.from({length:500},(_,i)=>file(i,i+1,'x'.repeat(5100)+i));
  const large=run(500,500,167,long);
  assert(large.length<=150000);
  assert.match(large,/Locators only \(\d+ of 499 files/);
  assert.match(large,/trimmed at 5000/);
  assert.match(large,/Display budget reached/);
  assert.match(large,/Missing matches do not establish absence/);
});
