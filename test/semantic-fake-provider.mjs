// Deterministic stand-in for the embedding API: words map to shared concept
// dimensions, so paraphrases land near each other without any network call.
import { createHash } from 'node:crypto';

const CONCEPTS = [
  ['frustrations', 'frustrate', 'annoyances', 'annoys', 'annoy', 'irritations', 'peeves', 'skin'],
  ['food', 'dishes', 'soup', 'bread', 'noodles', 'cuisine', 'eat', 'favourites', 'meals'],
  ['languages', 'fluent', 'tongues', 'speak', 'english'],
  ['vector', 'embedding', 'embeddings', 'retrieval', 'semantic'],
];

export class FakeEmbeddingProvider {
  constructor(dims = 1536) { this.model = 'fake-concepts-v1'; this.dims = dims; this.calls = 0; this.inputs = 0; this.fail = false; }
  vector(text) {
    const v = new Array(this.dims).fill(0);
    for (const token of text.toLowerCase().split(/[^a-z]+/).filter(t => t.length > 2)) {
      const concept = CONCEPTS.findIndex(words => words.includes(token));
      const slot = concept >= 0 ? concept : 16 + (createHash('sha256').update(token).digest().readUInt32BE(0) % (this.dims - 16));
      v[slot] += concept >= 0 ? 4 : 1;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map(x => x / norm);
  }
  async embed(inputs) {
    if (this.fail) throw Object.assign(new Error('embedding_provider_http_503'), { reason: 'http' });
    this.calls += 1; this.inputs += inputs.length;
    return { vectors: inputs.map(text => this.vector(text)), tokens: inputs.join(' ').split(/\s+/).length };
  }
}
