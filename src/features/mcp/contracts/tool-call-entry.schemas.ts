import { z } from "zod";

export const TOOL_CALL_ENTRY_KIND = "mcp.tool-call";

export const toolCallEntrySchema = z.object({
  tool: z.string(),
  client: z.string(),
  scope: z.string(),
  outcome: z.enum(["ok", "error", "unknown-tool", "refused"]),
  organizationId: z.string(),
  durationMs: z.number().nullable(),
});

export type ToolCallEntry = z.infer<typeof toolCallEntrySchema>;
