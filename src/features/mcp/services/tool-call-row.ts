import { after } from "next/server";
import { callLogSettled, recordCall } from "@/shared/lib/call-log";
import type { CallOutcome } from "@/shared/lib/call-log/call-record";
import { errorNameOf } from "@/shared/lib/error-name";
import { logger } from "@/shared/lib/logger";
import type { ToolCall } from "./tool-call";
import { showToolCallInDevConsole } from "./tool-call-probe";

export interface ToolCallEnd {
  outcome: CallOutcome;
  durationMs: number | null;
}

export function addToolCallRow(call: ToolCall, end: ToolCallEnd): void {
  const { connection, operation, correlationId } = call;
  const { outcome, durationMs } = end;
  showToolCallInDevConsole(call, end);
  try {
    recordCall({
      organizationId: connection.organizationId,
      credentialType: "oauth_client",
      credentialId: connection.clientId,
      userId: connection.userId,
      operation,
      method: null,
      status: null,
      outcome,
      reason: null,
      durationMs,
      correlationId,
      refusal: durationMs === null,
    });
  } catch (error) {
    logger.error("[MCP] The call could not be recorded", {
      correlationId,
      err: errorNameOf(error),
    });
  }
}

export function writeRowsAfterResponse(recorded: Promise<void>): void {
  try {
    after(async () => {
      await recorded;
      await callLogSettled();
    });
  } catch {
    // WHY: after() throws outside a request of Next.js. The buffer writes the row anyway, so
    // the caller still gets the answer.
  }
}

export function recordCallWithoutTool(
  call: ToolCall | null,
  outcome: CallOutcome,
): void {
  if (call !== null) {
    addToolCallRow(call, { outcome, durationMs: null });
    writeRowsAfterResponse(Promise.resolve());
  }
}
