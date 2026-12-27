import type { CallOutcome } from "@/shared/lib/call-log/call-record";
import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import {
  TOOL_CALL_ENTRY_KIND,
  type ToolCallEntry,
} from "../contracts/tool-call-entry.schemas";
import { UNKNOWN_TOOL, type ToolCall } from "./tool-call";

const ENTRY_OUTCOMES: Record<CallOutcome, ToolCallEntry["outcome"]> = {
  ok: "ok",
  failed: "error",
  error: "error",
  denied: "refused",
  invalid_input: "refused",
  mutation_denied: "refused",
  rate_limited: "refused",
};

function entryOutcome(
  operation: string,
  outcome: CallOutcome,
): ToolCallEntry["outcome"] {
  return operation === UNKNOWN_TOOL && outcome === "denied"
    ? "unknown-tool"
    : ENTRY_OUTCOMES[outcome];
}

export function showToolCallInDevConsole(
  { connection, operation }: ToolCall,
  { outcome, durationMs }: { outcome: CallOutcome; durationMs: number | null },
): void {
  devtoolsProbe.record(TOOL_CALL_ENTRY_KIND, (): ToolCallEntry => ({
    tool: operation,
    client: connection.clientId,
    scope: connection.scopes.join(" "),
    outcome: entryOutcome(operation, outcome),
    organizationId: connection.organizationId,
    durationMs,
  }));
}
