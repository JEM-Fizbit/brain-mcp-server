import { registerClaimTools } from "./claims.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerContextTools } from "./context.js";
import { registerUpdateTools } from "./update.js";
import { registerStatusTools } from "./status.js";
import { registerLogTools } from "./log.js";
import { registerLintTools } from "./lint.js";
import { registerSourceIngestionTools } from "./source-ingestion.js";
import { registerIngestTools } from "./ingest.js";
import { registerInboxTools } from "./inbox.js";
import { registerRegistryTools } from "./registry.js";
import { registerSemanticTools } from "./semantic.js";
import { registerSyncTools } from "./sync.js";
import { registerTaskTools } from "./tasks.js";

export function registerAllTools(server: McpServer): void {
  registerRegistryTools(server);
  registerSemanticTools(server);
  registerSyncTools(server);
  registerContextTools(server);
  registerClaimTools(server);
  registerUpdateTools(server);
  registerStatusTools(server);
  registerLogTools(server);
  registerTaskTools(server);
  registerLintTools(server);
  registerIngestTools(server);
  registerSourceIngestionTools(server);
  registerInboxTools(server);
}
