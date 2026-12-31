import { registerBrainTool } from "../services/tool-telemetry.js";
import { writePolicyForBrain } from "../services/write-policy-runtime.js";
import { describeCapabilities } from "../services/capabilities.js";
import { activeBrainStore } from "../services/active-brain-store.js";
import { McpServer } from "@modelcontextprotocol/server";
import { DescribeBrainSchema, ListBrainsSchema } from "../schemas/tools.js";
import {
  describeBrainForExtra,
  listBrainsForExtra,
} from "../services/request-context.js";

export function registerRegistryTools(server: McpServer): void {
  registerBrainTool(
    server,
    "brain_list_brains",
    {
      description: "List Brains visible to the current principal, including role and template metadata.",
      inputSchema: ListBrainsSchema,
    },
    async (_args, extra) => {
      try {
        const brains = await listBrainsForExtra(extra);
        return {
          content: [{ type: "text", text: JSON.stringify(brains, null, 2) }],
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: String(error) }],
          isError: true,
        };
      }
    }
  );

  registerBrainTool(
    server,
    "brain_describe",
    {
      description: "Describe one accessible Brain and its versioned operation capabilities, role requirements, effects, custody and preconditions before invoking tools. This read-only discovery does not change content or grant authority.",
      inputSchema: DescribeBrainSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ brain_id }, extra) => {
      try {
        const selected = await describeBrainForExtra(brain_id, extra);
        const brain={...selected,write_policy:await writePolicyForBrain(selected.id)};
        const result = { ...brain, capabilities: describeCapabilities(brain, brain.role, activeBrainStore().capabilities) };
        return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result };
      } catch (error) {
        return {
          content: [{ type: "text", text: String(error) }],
          isError: true,
        };
      }
    }
  );
}
