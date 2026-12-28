import type { Prisma } from "@/generated/prisma/client";
import { isDeclaredCodeShape } from "@/shared/lib/commands/error-code-shape";
import { storableData } from "@/shared/lib/storable-data";
import type { TransitionInput } from "../contracts/transition.schemas";
import type { WorkflowTransition } from "../define-workflow";
import { refusal } from "./refusal";

const MAX_VALUES_LENGTH = 10_000;
const MAX_KEPT_LENGTH = 4_000;

type Values = Readonly<Record<string, unknown>>;

type WithInput = Pick<WorkflowTransition, "input">;

// WHY: JSON cannot hold a bigint or a loop, and Postgres cannot hold a null character or half of
// a surrogate pair.
function storableJson(values: unknown): string | null {
  try {
    const json = JSON.stringify(values);
    return storableData(values) === values ? json : null;
  } catch {
    return null;
  }
}

function checkedJson(values: unknown, maxLength: number): string {
  const json = storableJson(values);
  if (json === null) {
    throw refusal("workflows.input-invalid");
  }
  if (json.length > maxLength) {
    throw refusal("workflows.input-too-large");
  }
  return json;
}

function isCodeOf(module: string, message: string): boolean {
  return (
    message.startsWith(`${module}.`) && isDeclaredCodeShape(message, module)
  );
}

export function parsedValues(
  { input }: WithInput,
  module: string,
  values: TransitionInput["values"] = {},
): Values | undefined {
  checkedJson(values, MAX_VALUES_LENGTH);
  if (input === undefined) {
    return undefined;
  }
  const { data, error } = input.schema.safeParse(values);
  if (error !== undefined) {
    const code = error.issues
      .map(({ message }) => message)
      .find((message) => isCodeOf(module, message));
    throw refusal(code ?? "workflows.input-invalid");
  }
  return data;
}

export function keptValues(
  { input }: WithInput,
  parsed: Values | undefined,
): Prisma.InputJsonObject | undefined {
  const keep = input?.keep;
  if (keep === undefined || parsed === undefined) {
    return undefined;
  }
  const kept = Object.fromEntries(
    Object.entries(parsed).filter(([name]) => keep.includes(name)),
  );
  return JSON.parse(
    checkedJson(kept, MAX_KEPT_LENGTH),
  ) as Prisma.InputJsonObject;
}
