import {
  createMcpHandler,
  ProtocolErrorCode,
} from "@modelcontextprotocol/server";
import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import type { McpToolRegistryInput } from "@/shared/lib/mcp-tools/types";
import { MAX_BODY_BYTES, type CallBody } from "./call-body";
import { callCorrelationId } from "./call-correlation-id";
import type { ToolCallReport } from "./call-recorder";
import { errorAnswer, NO_STORE } from "./endpoint-answers";
import { createMcpServer } from "./server-factory";

type Tools = McpToolRegistryInput["tools"];

// WHY: its answer stays open, so a caller would keep listening after losing access.
const OPEN_STREAM_METHOD = "subscriptions/listen";

function methodOf(call: object): unknown {
  return "method" in call ? call.method : undefined;
}

function requestIdOf(call: object): string | number | null {
  const id = "id" in call ? call.id : null;
  return typeof id === "string" || typeof id === "number" ? id : null;
}

function methodNotFound(call: object): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      id: requestIdOf(call),
      error: {
        code: ProtocolErrorCode.MethodNotFound,
        message: "Method not found",
      },
    },
    { status: 404, headers: NO_STORE },
  );
}

// WHY: responseMode "json" makes the SDK write to the console. No tool sends a message during a
// call, so a new client gets one JSON document without it.
function answerWithTools(
  request: Request,
  call: object,
  tools: Tools,
  report: ToolCallReport,
): Promise<Response> {
  const handler = createMcpHandler(() => createMcpServer(tools, report), {
    legacy: "stateless",
    maxRequestBodySize: MAX_BODY_BYTES,
    // WHY: the messages of the SDK repeat what the caller sent, so only the name is logged.
    onerror: (error) =>
      logger.warn("[MCP] The SDK refused or failed a request", {
        correlationId: callCorrelationId(),
        err: errorNameOf(error),
      }),
  });
  return handler.fetch(request, { parsedBody: call });
}

export async function answerProtocol(
  request: Request,
  body: CallBody,
  tools: Tools,
  report: ToolCallReport,
): Promise<Response> {
  switch (body.kind) {
    case "too-large":
      return errorAnswer(413, "too_large");
    case "timeout":
      return errorAnswer(408, "timeout");
    case "invalid":
      return errorAnswer(400, "invalid_request");
    case "call":
      return methodOf(body.call) === OPEN_STREAM_METHOD
        ? methodNotFound(body.call)
        : answerWithTools(request, body.call, tools, report);
  }
}
