// Pure scoring for the retrieval eval. A retriever returns ranked hits (any
// order of lines); the eval scores distinct files in first-seen rank order.

export function rankedFiles(hits) {
  const seen = new Set();
  const files = [];
  for (const hit of hits) {
    if (!seen.has(hit.filename)) {
      seen.add(hit.filename);
      files.push(hit.filename);
    }
  }
  return files;
}

/** 1-based rank of the first expected file, or null when none is returned. */
export function firstExpectedRank(files, expectAny) {
  const expected = new Set(expectAny);
  const index = files.findIndex((file) => expected.has(file));
  return index === -1 ? null : index + 1;
}

export function scoreCases(results, ks = [1, 3, 5]) {
  const groups = {};
  for (const result of results) {
    for (const key of ["all", result.kind]) {
      const group = (groups[key] ??= { cases: 0, rr: 0, hits: Object.fromEntries(ks.map((k) => [k, 0])) });
      group.cases += 1;
      if (result.rank !== null) {
        group.rr += 1 / result.rank;
        for (const k of ks) if (result.rank <= k) group.hits[k] += 1;
      }
    }
  }
  return Object.fromEntries(
    Object.entries(groups).map(([key, group]) => [
      key,
      {
        cases: group.cases,
        mrr: group.cases ? group.rr / group.cases : 0,
        ...Object.fromEntries(ks.map((k) => [`hit@${k}`, group.cases ? group.hits[k] / group.cases : 0])),
      },
    ])
  );
}
