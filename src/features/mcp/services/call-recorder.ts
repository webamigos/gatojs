import type { CallOutcome } from "@/shared/lib/call-log/call-record";
import { isEventStream, withStreamEnd } from "./stream-end";
import type { ToolCall } from "./tool-call";
import {
  addToolCallRow,
  writeRowsAfterResponse,
  type ToolCallEnd,
} from "./tool-call-row";

const CALLER_LEFT_STATUS = 499;

export interface ToolCallReport {
  started(): void;
  ended(end: ToolCallEnd): void;
}

const NOT_RECORDED: ToolCallReport = {
  started: () => undefined,
  ended: () => undefined,
};

function trackToolCall(call: ToolCall) {
  const { promise: recorded, resolve: markRecorded } =
    Promise.withResolvers<void>();
  let hasStarted = false;
  let hasEnded = false;

  const report: ToolCallReport = {
    started() {
      hasStarted = true;
    },
    ended(end) {
      if (hasEnded) {
        return;
      }
      hasEnded = true;
      addToolCallRow(call, end);
      markRecorded();
    },
  };

  return {
    report,
    recorded,
    // WHY: a tool goes on after its caller disconnects, and then only the tool knows the outcome.
    async exchangeEnded(outcomeWithoutTool: CallOutcome): Promise<void> {
      if (!hasStarted) {
        report.ended({ outcome: outcomeWithoutTool, durationMs: null });
      }
      await recorded;
    },
  };
}

function outcomeWithoutTool({ status }: Response): CallOutcome {
  if (status === CALLER_LEFT_STATUS) {
    return "failed";
  }
  return status >= 500 ? "error" : "invalid_input";
}

export async function recordToolCall(
  call: ToolCall | null,
  answerCall: (report: ToolCallReport) => Promise<Response>,
): Promise<Response> {
  if (call === null) {
    return answerCall(NOT_RECORDED);
  }
  const { report, recorded, exchangeEnded } = trackToolCall(call);
  // WHY: Next.js runs this when the socket closes, which can be before the answer is ready. So it
  // only waits for the row and never decides the outcome.
  writeRowsAfterResponse(recorded);
  try {
    const answer = await answerCall(report);
    const endOfAnswer = () => exchangeEnded(outcomeWithoutTool(answer));
    if (isEventStream(answer)) {
      return withStreamEnd(answer, endOfAnswer);
    }
    await endOfAnswer();
    return answer;
  } catch (error) {
    await exchangeEnded("error");
    throw error;
  }
}
