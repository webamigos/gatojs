import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getOrgContext, type OrgContext } from "@/shared/lib/auth/org-context";
import {
  currentRequestPrincipal,
  type RequestPrincipal,
} from "@/shared/lib/auth/request-principal";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";

export interface SeenCall {
  organizationScope: string | undefined;
  principal: RequestPrincipal | null;
  context: OrgContext;
}

export const seenCalls: SeenCall[] = [];

// WHY: the scope is read first, because getOrgContext() also remembers an organization.
async function recordCall(): Promise<SeenCall> {
  const organizationScope = currentRequestOrganization();
  const seen = {
    organizationScope,
    principal: currentRequestPrincipal(),
    context: await getOrgContext(),
  };
  seenCalls.push(seen);
  return seen;
}

export function createProbeServer(): McpServer {
  const server = new McpServer({ name: "probe", version: "1.0.0" });
  server.registerTool(
    "probe",
    {
      description: "Reports who acts",
      inputSchema: z.object({ note: z.string().optional() }),
    },
    async () => {
      const { context } = await recordCall();
      return {
        content: [
          {
            type: "text",
            text: `${context.userId} in ${context.organizationId}`,
          },
        ],
      };
    },
  );
  return server;
}
