// Local, explicitly enrolled Monitor observation. Never export matched text,
// filenames, scanner diagnostics, identifiers or content hashes to Dropbox.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { analyzeBrainGraph } from "../../dist/services/brain-graph.js";

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const binary = "/opt/homebrew/bin/gitleaks";
const config = path.join(os.homedir(), ".config/gitleaks/global.toml");

export async function scannerPins() {
  return {
    binary: sha(await fs.readFile(binary)),
    rules: sha(await fs.readFile(config)),
  };
}

export function samePins(a, b) {
  return (
    !!a &&
    !!b &&
    ["binary", "rules"].every(
      (k) => /^[0-9a-f]{64}$/.test(a[k]) && a[k] === b[k],
    )
  );
}

export function scanText(input, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const fail = () => reject(Error("Scanner unavailable"));
    const child = spawn(
      binary,
      [
        "stdin",
        "--config",
        config,
        "--ignore-gitleaks-allow",
        "--no-banner",
        "--report-format",
        "json",
        "--report-path",
        "-",
        "--log-level",
        "error",
        "--exit-code",
        "0",
      ],
      {
        cwd: "/",
        env: {},
        stdio: ["pipe", "pipe", "pipe"],
        timeout,
        killSignal: "SIGKILL",
      },
    );
    let bytes = 0,
      errors = false;
    const chunks = [];
    child.on("error", fail);
    child.stdin.on("error", fail);
    child.stderr.on("data", () => {
      errors = true;
    });
    child.stdout.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 4 * 1024 * 1024) {
        child.kill("SIGKILL");
        fail();
      } else chunks.push(chunk);
    });
    child.on("close", (code) => {
      if (code !== 0 || errors) return fail();
      try {
        resolve(
          parseReport(JSON.parse(Buffer.concat(chunks).toString("utf8"))),
        );
      } catch {
        fail();
      }
    });
    child.stdin.end(input);
  });
}

export function parseReport(findings) {
  if (!Array.isArray(findings)) throw Error("Invalid report");
  const types = new Set();
  for (const f of findings) {
    if (
      typeof f?.RuleID !== "string" ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(f.RuleID) ||
      typeof f.Secret !== "string" ||
      !f.Secret ||
      typeof f.Match !== "string" ||
      !f.Match.includes(f.Secret)
    )
      throw Error("Invalid finding");
    if (
      f.RuleID === "generic-api-key" &&
      /^strict[0-9]{2}-companion$/.test(f.Secret) &&
      f.Match.trimEnd() === "auth failures, " + f.Secret
    )
      continue;
    types.add(f.RuleID);
  }
  return [...types];
}

// Only a local operator may inspect locations. This helper returns no excerpts.
export async function inspectHeads(
  { pool, brainId, pins, inventoryHeads },
  scan = scanText,
  getPins = scannerPins,
) {
  const start = Date.now();
  if (!samePins(pins, await getPins())) throw Error("Scanner changed");
  const manifest = async (content) => {
    const { rows } = await pool.query(
      `select f.filename as file, f.current_revision_id::text as rev,
      r.content_sha256 as hash ${content ? ",r.content" : ""}
      from brain.brain_files f left join brain.brain_file_revisions r
        on r.id=f.current_revision_id and r.brain_id=f.brain_id and r.filename=f.filename
      where f.brain_id=$1 and r.deleted is not true order by f.filename`,
      [brainId],
    );
    if (
      !rows.length ||
      new Set(rows.map((r) => r.file)).size !== rows.length ||
      rows.some(
        (r) =>
          !r.rev ||
          !r.file.endsWith(".md") ||
          !r.hash ||
          (content &&
            (typeof r.content !== "string" || sha(r.content) !== r.hash)),
      )
    )
      throw Error("Incomplete inventory");
    return rows;
  };
  const rows = await manifest(true),
    locations = [],
    pages = new Map();
  // Bind the sync comparison, actual scan and final check to the same set.
  const requireSameHeads = (other) => {
    const expected = new Map(rows.map((r) => [r.file, r]));
    for (const row of other) {
      const r = expected.get(row.file);
      if (!r || r.rev !== row.rev || r.hash !== row.hash) break;
      expected.delete(row.file);
    }
    if (other.length !== rows.length || expected.size)
      throw Object.assign(Error("Unstable observation"), {
        code: "HEADS_MOVED",
      });
  };
  if (inventoryHeads) requireSameHeads(inventoryHeads);
  for (const row of rows) {
    if (Date.now() - start > 15000) throw Error("Scan over time");
    const types = await scan(row.content);
    if (types.length) locations.push({ file: row.file, types });
    if (!row.file.startsWith("sources/")) pages.set(row.file, row.content);
  }
  if (!pages.size || !samePins(pins, await getPins()))
    throw Error("Unstable observation");
  requireSameHeads(await manifest(false));
  const { edges, exempted } = analyzeBrainGraph(pages, {
    exempt_globs: ["archive/JOURNAL-*.md", "archive/LOG-*.md"],
  });
  const graph = new Map([...pages.keys()].map((k) => [k, new Set()]));
  for (const key of exempted) graph.delete(key);
  let links = 0;
  for (const { source, target } of edges) {
    if (!graph.has(source) || !graph.has(target) || source === target) continue;
    links++;
    graph.get(source).add(target);
    graph.get(target).add(source);
  }
  const seen = new Set();
  let components = 0;
  for (const root of graph.keys()) {
    if (seen.has(root)) continue;
    components++;
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (seen.has(node)) continue;
      seen.add(node);
      for (const link of graph.get(node)) stack.push(link);
    }
  }
  return {
    locations,
    summary: {
      version: 1,
      status: locations.length ? "review" : "checked",
      scanned: rows.length,
      flagged: locations.length,
      pages: graph.size,
      links,
      components,
    },
  };
}
