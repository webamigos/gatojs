import type { CallLogBuffer } from "./buffer";
import type { RefusalMerger } from "./merge-refusals";

export interface CallLog {
  buffer: CallLogBuffer;
  refusals: RefusalMerger;
}

const CALL_LOG = Symbol.for("gatojs.call-log");

// WHY: the production build can hold several copies of this module; globalThis makes them
// share one call log, which the shutdown step also reads.
const holder = globalThis as { [CALL_LOG]?: CallLog };

export function existingCallLog(): CallLog | undefined {
  return holder[CALL_LOG];
}

export function sharedCallLog(create: () => CallLog): CallLog {
  return (holder[CALL_LOG] ??= create());
}
