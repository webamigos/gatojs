import type { z } from "zod";
import type { ServiceResponse } from "./service-request";

export type ParsedResponse<T> = { ok: true; value: T } | { ok: false };

export function parseJson(body: Buffer): ParsedResponse<unknown> {
  try {
    return { ok: true, value: JSON.parse(body.toString("utf8")) };
  } catch {
    // WHY: the SyntaxError quotes the text of the service, so it must not leave this function.
    return { ok: false };
  }
}

export async function parseResponse<R extends z.ZodType | null>(
  schema: R,
  body: Buffer,
): Promise<ParsedResponse<ServiceResponse<R>>>;
// WHY: TypeScript cannot resolve ServiceResponse<R> inside a generic body; the signature above ties both together.
export async function parseResponse(
  schema: z.ZodType | null,
  body: Buffer,
): Promise<ParsedResponse<unknown>> {
  if (schema === null) {
    return { ok: true, value: undefined };
  }

  const json = parseJson(body);
  if (!json.ok) {
    return json;
  }

  const parsed = await schema.safeParseAsync(json.value);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
}
