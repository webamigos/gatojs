import { warnAboutDroppedRows } from "./dropped-rows";
import { endsWithin } from "./ends-within";
import { existingCallLog } from "./shared-call-log";

export const CALL_LOG_FLUSH_TIMEOUT_MS = 2000;

export async function flushCallLogOnShutdown(timeoutMs: number): Promise<void> {
  const callLog = existingCallLog();
  if (callLog === undefined) {
    return;
  }
  const { buffer, refusals } = callLog;
  refusals.drain().forEach((sum) => buffer.add(sum));
  const flushed = await endsWithin(buffer.flush(), timeoutMs);
  if (!flushed) {
    warnAboutDroppedRows(buffer.held());
  }
}
