import {
  consumePolicies,
  type ConsumedPolicies,
} from "@/shared/lib/rate-limit/consume-policies";
import { createFailedCallLimit } from "@/shared/lib/rate-limit/failed-calls";
import type { TokenConnection } from "../contracts/token-connection.schemas";
import { callsPerMinute } from "./endpoint-settings";

export const { blockedAddressSeconds, countFailedCall } = createFailedCallLimit(
  {
    module: "mcp",
    counter: "mcp-failures",
    label: "MCP",
    credential: "token",
  },
);

export function consumeCall({
  clientId,
  userId,
  organizationId,
}: TokenConnection): Promise<ConsumedPolicies> {
  return consumePolicies(
    "oauth_client",
    `${clientId}:${userId}:${organizationId}`,
    { name: "default", max: callsPerMinute() },
  );
}
