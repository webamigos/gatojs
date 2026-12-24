import type { Prisma } from "@/generated/prisma/client";
import {
  MAX_NUMBER_LENGTH,
  longestNumber,
  numberPattern,
  readFormat,
  tokensOf,
  unknownToken,
  type NumberFormat,
  type NumberPart,
} from "./services/number-format";
import type { NumberingPeriod } from "./services/period";

type ModelTypes = Prisma.TypeMap["model"];

type UniqueKey<Where> = Where extends unknown ? keyof Where : never;

type IsText<Value> = [Value] extends [string]
  ? string extends Value
    ? true
    : false
  : false;

type TextFieldUniqueInOrganization<Scalars, Unique> = {
  [Field in keyof Scalars & string]: IsText<
    NonNullable<Scalars[Field]>
  > extends true
    ? `organizationId_${Field}` extends Unique
      ? Field
      : never
    : never;
}[keyof Scalars & string];

type NumberFieldOf<Model extends Prisma.ModelName> = Model extends unknown
  ? TextFieldUniqueInOrganization<
      ModelTypes[Model]["payload"]["scalars"],
      UniqueKey<ModelTypes[Model]["operations"]["findUnique"]["args"]["where"]>
    >
  : never;

export type NumberedModel = {
  [Model in Prisma.ModelName]: [NumberFieldOf<Model>] extends [never]
    ? never
    : Model;
}[Prisma.ModelName];

export interface NumberingDefinition<Model extends NumberedModel> {
  key: string;
  model: Model;
  field: NumberFieldOf<Model>;
  format: string;
  reset: NumberingPeriod["reset"];
  yearStartsIn?: number;
  manual?: "format" | "free";
}

export interface Numbering<
  Model extends NumberedModel = NumberedModel,
> extends NumberFormat {
  readonly model: Model;
  readonly field: string;
  readonly manual: "format" | "free" | undefined;
}

const KEY_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+$/;

const definitionsByKey = new Map<string, string>();

function definitionProblem(
  {
    key,
    format,
    reset,
  }: Pick<NumberingDefinition<NumberedModel>, "key" | "format" | "reset">,
  yearStartsIn: number,
  parts: readonly NumberPart[],
): string | undefined {
  const tokens = tokensOf(parts);
  const has = (...names: typeof tokens) =>
    names.some((name) => tokens.includes(name));
  const unknown = unknownToken(format);

  if (!KEY_PATTERN.test(key)) {
    return "the key must look like <module>.<name>";
  }
  if (format !== format.trim()) {
    return "the format must not start or end with a space";
  }
  if (unknown !== undefined) {
    return `unknown token ${unknown}`;
  }
  if (tokens.filter((token) => token === "n").length !== 1) {
    return "the format needs {n} exactly once";
  }
  if (
    !Number.isInteger(yearStartsIn) ||
    yearStartsIn < 1 ||
    yearStartsIn > 12
  ) {
    return "yearStartsIn must be a month from 1 to 12";
  }
  if (yearStartsIn !== 1 && reset !== "yearly") {
    return "yearStartsIn needs a yearly reset";
  }
  if (reset === "monthly" && !(has("MM") && has("YYYY", "YY"))) {
    return "a monthly reset needs {MM} and {YYYY} or {YY}";
  }
  if (yearStartsIn !== 1 && !has("FY", "FYE")) {
    return `a year that starts in month ${yearStartsIn} needs {FY} or {FYE}`;
  }
  if (reset === "yearly" && !has("YYYY", "YY", "FY", "FYE")) {
    return "a yearly reset needs a year token";
  }
  if (longestNumber(parts) > MAX_NUMBER_LENGTH) {
    return `a number can have at most ${MAX_NUMBER_LENGTH} characters`;
  }
  return undefined;
}

function isKeyUsedByAnother(key: string, definition: string): boolean {
  const known = definitionsByKey.get(key);
  // WHY: a dev-server reload evaluates a changed definition file again.
  return (
    known !== undefined &&
    known !== definition &&
    process.env.NODE_ENV !== "development"
  );
}

export function defineNumbering<const Model extends NumberedModel>({
  key,
  model,
  field,
  format,
  reset,
  yearStartsIn = 1,
  manual,
}: NumberingDefinition<Model>): Numbering<Model> {
  const parts = readFormat(format);
  const definition = JSON.stringify({
    model,
    field,
    format,
    reset,
    yearStartsIn,
    manual,
  });
  const problem =
    definitionProblem({ key, format, reset }, yearStartsIn, parts) ??
    (isKeyUsedByAnother(key, definition)
      ? "two definitions use this key"
      : undefined);
  if (problem !== undefined) {
    throw new Error(`numbering ${key}: ${problem}`);
  }
  definitionsByKey.set(key, definition);
  return Object.freeze({
    key,
    model,
    field,
    reset,
    yearStartsIn,
    manual,
    parts,
    pattern: numberPattern(parts),
  });
}
