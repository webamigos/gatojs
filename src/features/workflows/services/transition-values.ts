import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { isDeclaredCodeShape } from "@/shared/lib/commands/error-code-shape";
import { storableData } from "@/shared/lib/storable-data";
import type { TransitionInput } from "../contracts/transition.schemas";
import type {
  TransitionSchema,
  Workflow,
  WorkflowTransition,
} from "../define-workflow";
import { refusal } from "./refusal";

const MAX_VALUES_LENGTH = 10_000;
const MAX_KEPT_LENGTH = 4_000;

type Values = Readonly<Record<string, unknown>>;

// WHY: JSON cannot hold a bigint or a loop.
function jsonOf(values: unknown): string | null {
  try {
    return JSON.stringify(values);
  } catch {
    return null;
  }
}

function assertSize(json: string, maxLength: number): void {
  if (json.length > maxLength) {
    throw refusal("workflows.input-too-large");
  }
}

function storableJson(values: unknown, maxLength: number): string {
  const json = jsonOf(values);
  if (json === null) {
    throw refusal("workflows.input-invalid");
  }
  assertSize(json, maxLength);
  // WHY: Postgres cannot hold a null character or half of a surrogate pair.
  if (storableData(values) !== values) {
    throw refusal("workflows.input-invalid");
  }
  return json;
}

function isCodeOf(module: string, message: string): boolean {
  return (
    message.startsWith(`${module}.`) && isDeclaredCodeShape(message, module)
  );
}

function schemaFailure({ key }: Workflow, name: string, error: unknown): Error {
  const what =
    error instanceof z.core.$ZodAsyncError
      ? "cannot be async; ask the database in check"
      : "threw an error";
  return new Error(`workflow ${key}: the schema of ${name} ${what}`);
}

function parseResult(
  workflow: Workflow,
  name: string,
  schema: TransitionSchema,
  values: unknown,
): ReturnType<TransitionSchema["safeParse"]> {
  try {
    // WHY: the compiled parser of Zod breaks on an async transform with a TypeError of its own.
    return schema.safeParse(values, { jitless: true });
  } catch (error) {
    // WHY: no cause, because the text of the error can hold a value, and the log would show it.
    throw schemaFailure(workflow, name, error);
  }
}

export function parsedValues(
  workflow: Workflow,
  name: string,
  values: TransitionInput["values"] = {},
): Values | undefined {
  const { input } = workflow.transitions[name];
  if (input === undefined) {
    assertSize(jsonOf(values) ?? "", MAX_VALUES_LENGTH);
    return undefined;
  }
  storableJson(values, MAX_VALUES_LENGTH);
  const { data, error } = parseResult(workflow, name, input.schema, values);
  if (error !== undefined) {
    const code = error.issues
      .map(({ message }) => message)
      .find((message) => isCodeOf(workflow.module, message));
    throw refusal(code ?? "workflows.input-invalid");
  }
  return data;
}

export function keptValues(
  { input }: Pick<WorkflowTransition, "input">,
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
    storableJson(kept, MAX_KEPT_LENGTH),
  ) as Prisma.InputJsonObject;
}
