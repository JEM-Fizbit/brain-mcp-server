import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { BRAIN_DIR } from "./constants.js";
import { createBrainMcpServer } from "./mcp-server.js";

async function main(): Promise<void> {
  if (process.env.TRANSPORT === "http") {
    const { startHttpServer } = await import("./http/server.js");
    await startHttpServer();
    return;
  }

  serveStdio(createBrainMcpServer, { legacy: "serve" });
  console.error(`[brain-mcp-server] Starting with BRAIN_DIR: ${BRAIN_DIR}`);
  console.error("[brain-mcp-server] Connected via stdio");
}

main().catch((error) => {
  console.error("[brain-mcp-server] Fatal error:", error);
  process.exit(1);
});
