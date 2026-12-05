#!/usr/bin/env node
// Retrieval quality eval: does search put the file that answers a question in
// its top results? Cases are private per Brain (see --cases); this runner only
// reads. Retrievers:
//   hosted  production PostgresRevisionStore.searchFiles (read-only SELECTs,
//           credentials from the selected Brain Monitor profile; BRAIN_ID required)
//   local   the filesystem ranker over a local markdown tree (--brain-dir)
//   hybrid  hosted keyword search fused with the pgvector index (spec 027), as
//           brain_search does when semantic retrieval is enabled; needs the
//           migration applied, the index built and OPENAI_API_KEY in the env
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { rankedFiles, firstExpectedRank, scoreCases } from "../evals/retrieval/metrics.mjs";

function parseArgs(argv) {
  const options = { cases: null, retriever: "hosted", brainDir: null, maxResults: 50, json: false, queryField: "query" };
  for (let index = 0; index < argv.length; index += 1) {
    const [flag, inline] = argv[index].split("=", 2);
    const value = () => inline ?? argv[++index];
    if (flag === "--cases") options.cases = path.resolve(value());
    else if (flag === "--retriever") options.retriever = value();
    else if (flag === "--brain-dir") options.brainDir = path.resolve(value());
    else if (flag === "--max-results") options.maxResults = Number(value());
    else if (flag === "--json") options.json = true;
    else if (flag === "--query-field") options.queryField = value();
    else if (flag === "--help" || flag === "-h") options.help = true;
    else throw new Error(`Unknown option: ${argv[index]}`);
  }
  return options;
}

const usage = `Usage: npm run eval:brain:retrieval -- --cases <file> [--retriever hosted|hybrid|local] [--brain-dir <dir>] [--query-field query|agent_query] [--json]`;

async function localRetriever(brainDir, maxResults) {
  const [{ readMarkdownTree }, { searchMarkdownFiles }] = await Promise.all([
    import("../evals/brain-routing/evaluator.mjs"),
    import("../dist/search-ranking.js"),
  ]);
  const { files } = await readMarkdownTree(brainDir);
  return { search: async (query) => searchMarkdownFiles(files, query, { maxResults }), close: async () => {} };
}

async function hostedRetriever(brainId, maxResults) {
  const [{ loadLocalEnv }, { default: pg }, { PostgresRevisionStore }] = await Promise.all([
    import("./lib/load-local-env.mjs"),
    import("pg"),
    import("../dist/sync/postgres-revision-store.js"),
  ]);
  loadLocalEnv();
  if (process.env.BRAIN_ID && process.env.BRAIN_ID !== brainId) {
    throw new Error(`BRAIN_ID ${process.env.BRAIN_ID} does not match the cases' brain_id ${brainId}.`);
  }
  if (!process.env.BRAIN_REVISION_DATABASE_URL) {
    throw new Error("No hosted database binding: set BRAIN_ID to a Brain Monitor profile.");
  }
  const pool = new pg.Pool({
    max: 2,
    connectionString: process.env.BRAIN_REVISION_DATABASE_URL,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
    query_timeout: 15_000,
  });
  const store = new PostgresRevisionStore(pool);
  return { search: (query) => store.searchFiles(brainId, query, { maxResults }), close: () => pool.end(), pool, store };
}

async function hybridRetriever(brainId, maxResults) {
  const keyword = await hostedRetriever(brainId, maxResults);
  if (!process.env.OPENAI_API_KEY) {
    await keyword.close();
    throw new Error("The hybrid retriever needs OPENAI_API_KEY in the environment (never pass it as an argument).");
  }
  const [{ semanticConfig }, { OpenAIEmbeddingProvider }, { PgSemanticIndex }, { fuseResults }] = await Promise.all([
    import("../dist/semantic/config.js"),
    import("../dist/semantic/provider.js"),
    import("../dist/semantic/store.js"),
    import("../dist/semantic/hybrid.js"),
  ]);
  const config = semanticConfig();
  const index = new PgSemanticIndex(keyword.pool, new OpenAIEmbeddingProvider(config.model, config.dims, process.env.OPENAI_API_KEY), config);
  const status = await index.status(brainId);
  console.log(`Semantic index: ${status.indexed}/${status.documents} documents indexed, ${status.stale} stale, ${status.chunks} chunks.`);
  // Same candidate budget as brain_search (src/semantic/hybrid.ts).
  const topK = Math.min(20, Math.max(5, Math.ceil(maxResults / 3)));
  return {
    search: async (query) => fuseResults(
      await keyword.search(query),
      await index.search(brainId, query, { topK, scopes: ["brain"] }),
      maxResults,
    ),
    close: keyword.close,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.cases) { console.log(usage); return; }
  const suite = JSON.parse(await fs.readFile(options.cases, "utf8"));
  const retriever = options.retriever === "local"
    ? await localRetriever(options.brainDir ?? path.join(os.homedir(), "Projects", "ai-brain-jem", "brain"), options.maxResults)
    : options.retriever === "hosted"
      ? await hostedRetriever(suite.brain_id, options.maxResults)
      : options.retriever === "hybrid"
        ? await hybridRetriever(suite.brain_id, options.maxResults)
      : (() => { throw new Error(`Unknown retriever ${options.retriever}`); })();

  const results = [];
  try {
    for (const testCase of suite.cases) {
      const started = Date.now();
      const files = rankedFiles(await retriever.search(testCase[options.queryField] ?? testCase.query));
      results.push({
        id: testCase.id, kind: testCase.kind, rank: firstExpectedRank(files, testCase.expect_any),
        returned: files.length, top: files.slice(0, 3), ms: Date.now() - started,
      });
    }
  } finally {
    await retriever.close();
  }

  const summary = scoreCases(results);
  const pct = (value) => `${Math.round(value * 100)}%`.padStart(5);
  console.log(`Retrieval eval — ${suite.brain_id} — retriever ${options.retriever} — field ${options.queryField} — ${results.length} cases`);
  console.log("group        cases  hit@1  hit@3  hit@5   MRR");
  for (const [group, s] of Object.entries(summary)) {
    console.log(`${group.padEnd(12)} ${String(s.cases).padStart(5)} ${pct(s["hit@1"])}  ${pct(s["hit@3"])}  ${pct(s["hit@5"])}  ${s.mrr.toFixed(2)}`);
  }
  const misses = results.filter((r) => r.rank === null || r.rank > 5);
  if (misses.length) {
    console.log("\nOutside top 5:");
    for (const miss of misses) {
      console.log(`  ${miss.id} [${miss.kind}] rank=${miss.rank ?? "none"} returned=${miss.returned} top=${miss.top.join(", ") || "-"}`);
    }
  }
  if (options.json) console.log(JSON.stringify({ retriever: options.retriever, brainId: suite.brain_id, summary, results }, null, 2));
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
