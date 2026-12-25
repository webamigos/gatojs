import { clientAddress } from "@/shared/lib/auth/client-address";
import type { RequestPrincipal } from "@/shared/lib/auth/request-principal";
import { correlationIdOf } from "@/shared/lib/call-log/correlation-id";
import { logger } from "@/shared/lib/logger";
import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";
import { rateLimitHeaders } from "@/shared/lib/rate-limit/rate-limit-headers";
import { withHeaders } from "@/shared/lib/with-headers";
import {
  tokenConnectionSchema,
  type TokenConnection,
} from "../contracts/token-connection.schemas";
import {
  BODY_OF_A_CALL,
  BODY_OF_A_LIMITED_CALL,
  readCallBody,
} from "./call-body";
import { recordToolCall } from "./call-recorder";
import {
  errorAnswer,
  NO_STORE,
  preflightAnswer,
  rateLimited,
} from "./endpoint-answers";
import { recordGrantUse } from "./grant-activity";
import { blockedAddressSeconds, consumeCall, countFailedCall } from "./limits";
import {
  comesFromAllowedOrigin,
  corsHeaders,
  isSentToThisApp,
  preflightHeaders,
} from "./origin-check";
import { resolvePrincipal } from "./principal-resolver";
import { answerProtocol } from "./protocol-handler";
import { checkToken } from "./token-check";
import { toolCallOf, type ToolCall } from "./tool-call";
import { recordCallWithoutTool } from "./tool-call-row";

type RunAsPrincipal = (
  principal: RequestPrincipal,
  run: () => Promise<Response>,
) => Promise<Response>;

interface Call {
  request: Request;
  correlationId: string;
  tools: McpToolRegistryInput["tools"];
  runAs: RunAsPrincipal;
}

function refusedConnection(correlationId: string): Response {
  logger.info("[MCP] The user of a valid token may not connect", {
    correlationId,
  });
  return errorAnswer(403, "forbidden");
}

async function principalOf(
  connection: TokenConnection,
  correlationId: string,
  toolCall: ToolCall | null,
): Promise<RequestPrincipal | null> {
  try {
    return await resolvePrincipal(connection, correlationId);
  } catch (error) {
    recordCallWithoutTool(toolCall, "error");
    throw error;
  }
}

async function answerConnection(
  { request, correlationId, tools, runAs }: Call,
  connection: TokenConnection,
): Promise<Response> {
  const { quotas, retryAfterSeconds } = await consumeCall(connection);
  const quotaHeaders = rateLimitHeaders(quotas);
  const body = await readCallBody(
    request,
    retryAfterSeconds === null ? BODY_OF_A_CALL : BODY_OF_A_LIMITED_CALL,
  );
  const toolCall = toolCallOf(body, tools, { connection, correlationId });
  if (retryAfterSeconds !== null) {
    recordCallWithoutTool(toolCall, "rate_limited");
    return rateLimited(retryAfterSeconds, quotaHeaders);
  }
  const principal = await principalOf(connection, correlationId, toolCall);
  if (principal === null) {
    return withHeaders(refusedConnection(correlationId), quotaHeaders);
  }
  await recordGrantUse(connection);
  const answer = await recordToolCall(toolCall, (report) =>
    runAs(principal, () => answerProtocol(request, body, tools, report)),
  );
  return withHeaders(answer, quotaHeaders);
}

async function answer(call: Call): Promise<Response> {
  const { request } = call;
  if (!comesFromAllowedOrigin(request) || !isSentToThisApp(request)) {
    return errorAnswer(403, "forbidden");
  }
  const { claims, refusal } = await checkToken(request);
  if (refusal !== null) {
    const address = clientAddress(request);
    const blockedSeconds = await blockedAddressSeconds(address);
    if (blockedSeconds !== null) {
      return rateLimited(blockedSeconds);
    }
    const wasSent = request.headers.has("authorization");
    await countFailedCall(address, wasSent ? "invalid" : "missing");
    return refusal;
  }
  const connection = tokenConnectionSchema.safeParse(claims);
  return connection.success
    ? answerConnection(call, connection.data)
    : refusedConnection(call.correlationId);
}

export async function answerCall(
  request: Request,
  tools: McpToolRegistryInput["tools"],
  runAs: RunAsPrincipal,
): Promise<Response> {
  const correlationId = correlationIdOf(request.headers);
  const ownHeaders = {
    ...NO_STORE,
    ...corsHeaders(request),
    "x-correlation-id": correlationId,
  };
  try {
    return withHeaders(
      await answer({ request, correlationId, tools, runAs }),
      ownHeaders,
    );
  } catch (error) {
    logger.error("[MCP] Call failed", { correlationId, error });
    return errorAnswer(500, "internal", ownHeaders);
  }
}

export function answerPreflight(request: Request): Response {
  return preflightAnswer(preflightHeaders(request));
}
