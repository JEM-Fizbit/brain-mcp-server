import test from 'node:test';
import assert from 'node:assert/strict';
import {rankedFiles, firstExpectedRank, scoreCases} from '../evals/retrieval/metrics.mjs';

test('retrieval metrics rank distinct files and score hit@k and MRR', () => {
  const files = rankedFiles([{filename: 'a.md'}, {filename: 'a.md'}, {filename: 'b.md'}, {filename: 'c.md'}]);
  assert.deepEqual(files, ['a.md', 'b.md', 'c.md']);
  assert.equal(firstExpectedRank(files, ['c.md', 'z.md']), 3);
  assert.equal(firstExpectedRank(files, ['z.md']), null);
  const s = scoreCases([
    {kind: 'paraphrase', rank: 1}, {kind: 'paraphrase', rank: 4},
    {kind: 'paraphrase', rank: null}, {kind: 'exact', rank: 2},
  ]);
  assert.equal(s.all.cases, 4);
  assert.equal(s.paraphrase['hit@1'], 1 / 3);
  assert.equal(s.paraphrase['hit@5'], 2 / 3);
  assert.equal(s.exact['hit@3'], 1);
  assert.equal(s.all.mrr, (1 + 0.25 + 0 + 0.5) / 4);
});
