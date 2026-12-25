import { z } from "zod";
import {
  defineMcpTools,
  defineQueryTool,
} from "@/shared/lib/mcp-tools/define-mcp-tools";
import { whoamiSchema } from "./contracts/whoami.schemas";
import { whoami } from "./services/queries/whoami-query";

export const mcpTools = defineMcpTools("mcp", {
  "mcp.whoami": defineQueryTool({
    title: "Who am I",
    description:
      "Tells which user and organization the tools act for, the role of the user there, the granted scopes and the name of the app.",
    input: z.object({}),
    output: whoamiSchema,
    run: whoami,
  }),
});
