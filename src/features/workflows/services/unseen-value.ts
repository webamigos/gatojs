import type { z } from "zod";
import type { ShownInput } from "./transition-fields";

interface SchemaParts {
  readonly type: string;
  readonly innerType?: z.core.$ZodType;
  readonly in?: z.core.$ZodType;
  readonly out?: z.core.$ZodType;
  readonly options?: readonly z.core.$ZodType[];
}

const UNSEEN_VALUES: ReadonlyMap<string, string> = new Map([
  ["default", "default"],
  ["prefault", "default"],
  ["catch", "fallback"],
]);

function unseenIn(schema: z.core.$ZodType): string | undefined {
  const parts: SchemaParts = schema._zod.def;
  const { type, innerType, in: before, out: after, options = [] } = parts;
  return (
    UNSEEN_VALUES.get(type) ??
    [innerType, before, after, ...options]
      .filter((part) => part !== undefined)
      .map(unseenIn)
      .find((found) => found !== undefined)
  );
}

export function unseenValue({
  schema,
  fields,
}: ShownInput): string | undefined {
  return Object.keys(fields)
    .map((name) => {
      const kind = unseenIn(schema.shape[name]);
      return kind && `${kind} of field ${name}`;
    })
    .find((found) => found !== undefined);
}
