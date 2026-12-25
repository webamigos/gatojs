import { z } from "zod";

function isSchema(value: unknown): value is z.core.$ZodType {
  return value instanceof z.core.$ZodType;
}

function letsOtherFieldsOut(schema: z.core.$ZodType): boolean {
  if (schema instanceof z.core.$ZodRecord) {
    return schema._zod.def.mode === "loose";
  }
  if (!(schema instanceof z.core.$ZodObject)) {
    return false;
  }
  const { catchall } = schema._zod.def;
  return catchall !== undefined && !(catchall instanceof z.core.$ZodNever);
}

function partsOf(schema: z.core.$ZodType): z.core.$ZodType[] {
  if (schema instanceof z.core.$ZodLazy) {
    return [schema._zod.innerType];
  }
  if (schema instanceof z.core.$ZodObject) {
    return Object.values(schema._zod.def.shape);
  }
  return Object.values(schema._zod.def).flat().filter(isSchema);
}

export function hasOpenObject(output: z.core.$ZodType): boolean {
  const seen = new Set([output]);
  for (const schema of seen) {
    if (letsOtherFieldsOut(schema)) {
      return true;
    }
    partsOf(schema).forEach((part) => seen.add(part));
  }
  return false;
}
