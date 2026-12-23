import type { z } from "zod";
import type { ServiceResponse } from "./service-request";

export type ResponseProblem = "not-json" | "schema-mismatch";

export type ParsedResponse<T> =
  { ok: true; value: T } | { ok: false; problem: ResponseProblem };

export function parseJson(body: Buffer): ParsedResponse<unknown> {
  try {
    return { ok: true, value: JSON.parse(body.toString("utf8")) };
  } catch {
    // WHY: the SyntaxError quotes the text of the service, so it must not leave this function.
    return { ok: false, problem: "not-json" };
  }
}

async function parseWith(
  schema: z.ZodType,
  json: unknown,
): Promise<ParsedResponse<unknown>> {
  const mismatch = { ok: false, problem: "schema-mismatch" } as const;

  try {
    const parsed = await schema.safeParseAsync(json);
    return parsed.success ? { ok: true, value: parsed.data } : mismatch;
  } catch {
    // WHY: an error thrown by a transform or a refinement can quote the text of the service.
    return mismatch;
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
  return json.ok ? parseWith(schema, json.value) : json;
}
