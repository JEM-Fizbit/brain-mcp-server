import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { handleHttpRequest } from "../dist/http/server.js";
import { issueAccessToken } from "../dist/oauth/jwt.js";
import { TOOL_MINIMUM_ROLES } from "../dist/services/tool-authority.js";

const id = "synthetic-brain";
const marker = "synthetic-file-824";
const metadata = { name: "generation-check", version: "1" };
const read = { name: "brain_read_file", arguments: { brain_id: id, filename: "sample.md" } };

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "mcp-generation-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const registry = path.join(root, "registry.json");
  const file = path.join(root, "sample.md");
  await writeFile(file, marker);
  const roles = ["reader", "member", "admin", "owner"];
  await writeFile(registry, JSON.stringify({
    version: 1,
    brains: [{ id, type: "personal", template_used: "personal", integration_mode: "vertical",
      storage_backend: "filesystem", storage_config: { brain_dir: root, repo_path: root } }],
    principals: roles.map(role => ({ provider: "github", provider_user_id: role, roles: { [id]: role } })),
  }));
  const env = { BRAIN_ID: id, BRAIN_DIR: root, BRAIN_PLATFORM_CONFIG: registry, BRAIN_AUTO_SYNC: "0",
    BRAIN_AUTO_PUSH: "0", BRAIN_REVISION_STORE: "filesystem", BRAIN_ACCESS_GRANT_STORE: "registry",
    BRAIN_EXPERIMENTAL_REVISION_STORE_FILE: "", BRAIN_HOSTED_MCP_LATENCY_DB_WRITE: "0" };
  const saved = new Map(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [k,v] of saved) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  return { file, env, roles };
}

function makeClient(era) {
  return new Client(metadata, { versionNegotiation: { mode: era === "modern" ? { pin: "2026-07-28" } : "legacy" } });
}

async function checkTools(client, era) {
  assert.equal(client.getProtocolEra(), era);
  if (era === "modern") {
    assert.equal(client.getNegotiatedProtocolVersion(), "2026-07-28");
    assert.ok(client.getDiscoverResult());
  }
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), Object.keys(TOOL_MINIMUM_ROLES).sort());
  for (const tool of tools) {
    if (Object.keys(tool.inputSchema.properties ?? {}).length)
      assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
  }
  assert.ok(!JSON.stringify(tools).includes('"format":"ends_with"'));
  const result = await client.callTool(read);
  assert.ok(!result.isError && JSON.stringify(result.content).includes(marker));
  const absent = await client.callTool({ ...read, arguments: { ...read.arguments, filename: "absent.md" } });
  assert.equal(absent.isError, true);
  const invalid = await client.callTool({ ...read, arguments: { ...read.arguments, scope: "invalid" } });
  assert.equal(invalid.isError, true);
}

for (const era of ["legacy", "modern"]) {
  test(era + " stdio discovers the complete registry, reads and validates", { timeout: 30000 }, async t => {
    const { env } = await fixture(t);
    const client = makeClient(era);
    t.after(() => client.close());
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))], env, stderr: "ignore" }));
    await checkTools(client, era);
  });

  test(era + " HTTP keeps each caller's role and refuses out-of-scope writes", { timeout: 30000 }, async t => {
    const { file, roles } = await fixture(t);
    const config = { issuer: "http://127.0.0.1", resourceUri: "http://127.0.0.1/mcp",
      identityProviders: ["github"], signingSecret: randomUUID(), accessTokenTtlSec: 300 };
    const server = http.createServer((req, res) => void handleHttpRequest(req, res, { config, state: {} }));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => { server.closeAllConnections(); server.close(); });
    const endpoint = new URL("http://127.0.0.1:" + server.address().port + "/mcp");
    for (const role of roles) {
      const { token } = issueAccessToken(config, { sub: "github:" + role, provider: "github", providerUserId: role,
        clientId: "fixture", scope: "mcp:tools" });
      const headers = { Authorization: "Bearer " + token };
      const client = makeClient(era);
      try {
        await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { headers } }));
        const list = await client.callTool({ name: "brain_list_brains", arguments: {} });
        const brains = JSON.parse(list.content[0].text);
        assert.deepEqual(brains.map(b => [b.id, b.role]), [[id, role]]);
        const other = await client.callTool({ ...read, arguments: { ...read.arguments, brain_id: "other-brain" } });
        assert.equal(other.isError, true);
        if (role === "reader") {
          await checkTools(client, era);
          const refused = await client.callTool({ name: "brain_update_file", arguments:
            { ...read.arguments, mode: "append", content: "must-not-appear" } });
          assert.equal(refused.isError, true);
          assert.match(refused.content[0].text, /requires member/);
          assert.equal(await readFile(file, "utf8"), marker);
          if (era === "modern") {
            const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: {
              ...read, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28",
                "io.modelcontextprotocol/clientInfo": metadata, "io.modelcontextprotocol/clientCapabilities": {} }
            }});
            const route = { ...headers, "Content-Type": "application/json", Accept: "application/json, text/event-stream",
              "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": read.name };
            const post = overrides => fetch(endpoint, { method: "POST", headers: { ...route, ...overrides }, body });
            const good = await post({});
            assert.equal(good.status, 200);
            assert.match(good.headers.get("content-type"), /application\/json/);
            assert.ok(JSON.stringify((await good.json()).result.content).includes(marker));
            for (const mismatch of [{ "Mcp-Method": "tools/list" }, { "Mcp-Name": "brain_list_brains" }]) {
              const response = await post(mismatch);
              assert.equal(response.status, 400);
              const result = await response.json();
              assert.ok(result.error && !result.result);
            }
          }
        } else if (role === "member") {
          // Disposable file-backed revision store. No Postgres or hosted data.
          const { activeBrainStore } = await import("../dist/services/active-brain-store.js");
          process.env.BRAIN_EXPERIMENTAL_REVISION_STORE_FILE = file + ".json";
          try {
            const store = activeBrainStore();
            const replace = (content, expected_revision) => client.callTool({ name: "brain_update_file",
              arguments: { ...read.arguments, content, mode: "replace", expected_revision } });
            assert.ok(!(await replace("original", "new")).isError);
            const { revisionId } = await store.readFileSnapshot(id, "sample.md");
            const observed = await client.callTool(read);
            assert.ok(JSON.stringify(observed.content).includes(revisionId));
            assert.ok(!(await replace("accepted", revisionId)).isError);
            const stale = await replace("refused", revisionId);
            assert.equal(stale.isError, true);
            assert.match(stale.content[0].text, /Stale/);
            assert.equal(await store.readFile(id, "sample.md"), "accepted");
          } finally {
            process.env.BRAIN_EXPERIMENTAL_REVISION_STORE_FILE = "";
          }
        }
      } finally {
        await client.close();
      }
    }
  });
}

test("stored GUIDs and older observation times survive schema validation unchanged", async () => {
  const { SourceReferenceArtifactSchema } = await import("../dist/source-references/schema.js");
  const artifact = { id: "11111111-2222-3333-4444-555555555555", kind: "original", label: "fixture", providerId: "fixture" };
  for (const observedAt of ["2024-02-29T12:30Z", "2026-01-01T10:15:22+0100", "2026-01-01T10:15:22.123-05:00"]) {
    const input = { ...artifact, observedAt };
    assert.deepEqual(SourceReferenceArtifactSchema.parse(input), input);
  }
  for (const observedAt of ["2025-02-29T12:00Z", "2026-01-01T00:00", "not-a-time"])
    assert.equal(SourceReferenceArtifactSchema.safeParse({ ...artifact, observedAt }).success, false);
  assert.equal(SourceReferenceArtifactSchema.safeParse({ ...artifact, id: "bad" }).success, false);
});

test("each HTTP generation records exactly one sanitised event per completed handler", async t => {
  await fixture(t);
  const { default: pg } = await import("pg");
  const rows = [];
  t.mock.method(pg.Pool.prototype, "connect", () => { throw new Error("No actual database for this test"); });
  t.mock.method(pg.Pool.prototype, "query", async (sql, params) => {
    assert.match(sql, /insert into brain\.sync_events/);
    rows.push({ brain: params[0], type: params[1], ms: params[3], meta: JSON.parse(params[4]) });
    return { rows: [] };
  });
  const overrides = { TRANSPORT: "http", BRAIN_REVISION_STORE: "postgres",
    BRAIN_REVISION_DATABASE_URL: "synthetic-memory-only", BRAIN_HOSTED_MCP_LATENCY_DB_WRITE: "1",
    BRAIN_HOSTED_MCP_LATENCY_AWAIT_DB_WRITE: "1" };
  const prior = Object.entries(overrides).map(([key]) => [key, process.env[key]]);
  t.after(() => { for (const [k,v] of prior) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
  Object.assign(process.env, overrides);
  const config = { issuer: "http://127.0.0.1", resourceUri: "http://127.0.0.1/mcp",
    identityProviders: ["github"], signingSecret: randomUUID(), accessTokenTtlSec: 300 };
  const server = http.createServer((req, res) => void handleHttpRequest(req, res, { config, state: {} }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const endpoint = new URL("http://127.0.0.1:" + server.address().port + "/mcp");
  const { token } = issueAccessToken(config, { sub: "github:reader", provider: "github",
    providerUserId: "reader", clientId: "fixture", scope: "mcp:tools" });
  for (const era of ["legacy", "modern"]) {
    rows.length = 0;
    const client = makeClient(era);
    try {
      const headers = { Authorization: "Bearer " + token };
      await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { headers } }));
      assert.equal(client.getProtocolEra(), era);
      const list = await client.callTool({ name: "brain_list_brains", arguments: {} });
      assert.equal(JSON.parse(list.content[0].text)[0].role, "reader");
      const denied = await client.callTool({ name: "brain_update_file", arguments:
        { ...read.arguments, mode: "append", content: marker } });
      assert.match(denied.content[0].text, /requires member/);
      assert.deepEqual(rows.map(r => [r.meta.name, r.meta.ok]), [["brain_list_brains", true], ["brain_update_file", false]]);
      assert.ok(rows.every(r => r.brain === id && r.type === "hosted_mcp_latency" && r.ms >= 0 &&
        r.meta.version === 5 && r.meta.timingLayer === "server_tool" && r.meta.source === "hosted_mcp_server"));
      assert.ok(!JSON.stringify(rows).includes(marker) && !JSON.stringify(rows).includes(token));
    } finally {
      await client.close();
    }
  }
});
