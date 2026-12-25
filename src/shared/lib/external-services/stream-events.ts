import type { z } from "zod";
import { orAbort } from "@/shared/lib/outbound/or-abort";
import {
  logFailedEventHandler,
  logSkippedEvent,
  type StreamLogFields,
} from "./observe";
import { parseWith } from "./response-body";
import type { StreamOptions } from "./service-request";

function atMostOnce<A extends unknown[]>(
  run: (...args: A) => void,
): (...args: A) => void {
  let hasRun = false;

  return (...args) => {
    if (!hasRun) {
      hasRun = true;
      run(...args);
    }
  };
}

export function eventReceiver<E extends z.ZodType>(
  { event: schema, onEvent }: StreamOptions<E>,
  signal: AbortSignal,
  fields: StreamLogFields,
): (event: unknown) => Promise<void> {
  const logSkippedOnce = atMostOnce(logSkippedEvent);
  const logFailedOnce = atMostOnce(logFailedEventHandler);

  return async (event) => {
    const parsed = await orAbort(signal, () => parseWith(schema, event));
    if (!parsed.ok) {
      logSkippedOnce(fields);
      return;
    }

    try {
      await orAbort(signal, async () => onEvent(parsed.value));
    } catch (error) {
      signal.throwIfAborted();
      logFailedOnce(fields, error);
    }
  };
}
