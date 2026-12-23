import { z } from "zod";
import { newId } from "@/shared/lib/ids";

// WHY: an API key fits looser patterns, such as letters, digits and "._:-", so a caller could
// store a key in the log through this header.
const callerIdSchema = z.union([z.uuid(), z.string().regex(/^[0-9a-f]{32}$/i)]);

export function correlationIdOf(headers: Headers): string {
  const sent = callerIdSchema.safeParse(headers.get("x-correlation-id"));
  return sent.data ?? newId();
}
