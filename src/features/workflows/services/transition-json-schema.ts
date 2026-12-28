import { z } from "zod";
import type { TransitionSchema } from "../define-workflow";

export type JsonSchema = z.core.JSONSchema.BaseSchema;

export function jsonSchemaOf(
  schema: TransitionSchema,
  io: "input" | "output",
): JsonSchema {
  return z.toJSONSchema(schema, {
    io,
    unrepresentable: "any",
    // WHY: with the ids of the project a schema becomes a reference, and one id used twice throws.
    metadata: z.registry(),
  });
}
