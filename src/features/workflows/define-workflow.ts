import type { z } from "zod";
import type { PermissionKey } from "@/extension-points.generated";
import type { Prisma } from "@/generated/prisma/client";
import type { prisma } from "@/shared/lib/prisma";
import type { StatusTransition } from "./contracts/transition.schemas";
import { keptSecret } from "./services/kept-secret";
import { hiddenField } from "./services/transition-fields";
import { unseenValue } from "./services/unseen-value";

export type RecordOf<Model extends Prisma.ModelName> =
  Prisma.TypeMap["model"][Model]["payload"]["scalars"];

// WHY: roles have their own rules, and a transition must not rewrite the history.
type CandidateModel = Exclude<Prisma.ModelName, "Member" | "StatusChange">;

type ReservedField<Model extends WorkflowModel> =
  "id" | "organizationId" | (Model extends "Invitation" ? "role" : never);

export type WorkflowModel = {
  [Model in CandidateModel]: RecordOf<Model> extends {
    id: string;
    organizationId: string;
  }
    ? Model
    : never;
}[CandidateModel];

type WorkflowField<Model extends WorkflowModel> = {
  [Field in keyof RecordOf<Model> & string]: Field extends ReservedField<Model>
    ? never
    : [RecordOf<Model>[Field]] extends [string]
      ? Field
      : never;
}[keyof RecordOf<Model> & string];

type SinceField<Model extends WorkflowModel> = {
  [Field in keyof RecordOf<Model> & string]: Field extends
    "createdAt" | "updatedAt"
    ? never
    : [RecordOf<Model>[Field]] extends [Date]
      ? Field
      : never;
}[keyof RecordOf<Model> & string];

// WHY: without the distribution no workflow of one model fits the parameter type Workflow.
type CoveredField<Model extends WorkflowModel> = Model extends WorkflowModel
  ? Exclude<
      keyof RecordOf<Model> & string,
      "id" | "organizationId" | "updatedAt"
    >
  : never;

type StatusOf<
  Model extends WorkflowModel,
  Field extends WorkflowField<Model>,
> = RecordOf<Model>[Field] & string;

// WHY: only the root client has $disconnect, and there a refusal would not undo the new status.
export type WorkflowTransaction = Parameters<
  Parameters<typeof prisma.$transaction>[0]
>[0] & { $disconnect?: never };

export type WorkflowBadge =
  | "secondary"
  | "info"
  | "warning"
  | "success"
  | "destructive"
  | "outline"
  | "violet"
  | "cyan";

export interface WorkflowStatus {
  readonly labelKey: string;
  readonly badge: WorkflowBadge;
  readonly retired?: true;
  readonly remindAfterDays?: number;
}

export interface WorkflowApprovals<
  Model extends WorkflowModel = WorkflowModel,
> {
  readonly covers: readonly CoveredField<Model>[];
  needs(record: RecordOf<Model>): readonly PermissionKey[];
}

export type TransitionSchema = z.ZodObject<
  z.core.$ZodShape,
  z.core.$ZodObjectConfig
>;

export interface TransitionFieldDefinition {
  readonly labelKey: string;
  readonly multiline?: true;
  readonly options?: Readonly<Record<string, string>>;
}

interface TextFieldDefinition extends TransitionFieldDefinition {
  readonly options?: undefined;
}

interface ChoiceFieldDefinition<
  Value extends string,
> extends TransitionFieldDefinition {
  readonly multiline?: undefined;
  readonly options: Readonly<Record<Value, string>>;
}

interface PlainFieldDefinition extends TransitionFieldDefinition {
  readonly multiline?: undefined;
  readonly options?: undefined;
}

type StringFieldDefinition<Value extends string> = string extends Value
  ? TextFieldDefinition
  : ChoiceFieldDefinition<Value>;

type FieldDefinitionOf<Value> = unknown extends Value
  ? TransitionFieldDefinition
  : [Value] extends [string]
    ? StringFieldDefinition<Value>
    : PlainFieldDefinition;

type FieldNameOf<Schema extends TransitionSchema> = keyof Schema["shape"] &
  string;

type FieldDefinitions<Schema extends TransitionSchema> = {
  readonly [Name in FieldNameOf<Schema>]: FieldDefinitionOf<
    NonNullable<z.input<Schema["shape"][Name]>>
  >;
};

interface KeptFields<Schema extends TransitionSchema> {
  readonly schema: Schema;
  readonly keep?: readonly FieldNameOf<Schema>[];
}

interface ShownFields<
  Schema extends TransitionSchema,
> extends KeptFields<Schema> {
  readonly fields: FieldDefinitions<Schema>;
  readonly form?: undefined;
  readonly labels?: undefined;
}

interface CustomForm<
  Schema extends TransitionSchema,
> extends KeptFields<Schema> {
  readonly form: "custom";
  readonly fields?: undefined;
  readonly labels?: Readonly<Partial<Record<FieldNameOf<Schema>, string>>>;
}

export type TransitionInputDefinition<
  Schema extends TransitionSchema = TransitionSchema,
> = ShownFields<Schema> | CustomForm<Schema>;

type InputOf<Schema> = Schema extends TransitionSchema
  ? TransitionInputDefinition<Schema>
  : undefined;

type ValuesOf<Schema> = Schema extends TransitionSchema
  ? z.output<Schema>
  : undefined;

export interface WorkflowTransition<
  Model extends WorkflowModel = WorkflowModel,
  Status extends string = string,
  Schema = TransitionSchema | undefined,
> {
  readonly from: readonly Status[];
  readonly to: Status;
  readonly permission: PermissionKey | null;
  readonly labelKey: string;
  readonly reason?: "required" | "optional";
  readonly destructive?: true;
  readonly blockedWhenImpersonating?: true;
  readonly decision?: true;
  readonly external?: true;
  readonly afterDays?: number;
  readonly approvals?: WorkflowApprovals<Model>;
  readonly input?: InputOf<Schema>;
  refuse?(
    record: RecordOf<Model>,
    actor: { userId: string | null },
  ): string | null;
  check?(
    tx: WorkflowTransaction,
    given: {
      record: RecordOf<Model>;
      input: ValuesOf<Schema>;
      organizationId: string;
      userId: string | null;
    },
  ): Promise<string | null>;
  onTransition?(
    tx: WorkflowTransaction,
    change: StatusTransition,
    actor: { organizationId: string; actorUserId: string | null },
    input: ValuesOf<Schema>,
  ): Promise<void>;
}

// WHY: the first part only infers the schema of each transition, so that the hooks of the second
// part get the type of their own values.
type TransitionDefinitions<
  Model extends WorkflowModel,
  Status extends string,
  Schemas extends Record<string, unknown>,
> = {
  readonly [Name in keyof Schemas]: {
    readonly input?: { readonly schema: Schemas[Name] };
  };
} & {
  readonly [Name in keyof Schemas & string]: WorkflowTransition<
    Model,
    Status,
    Schemas[Name]
  >;
};

export interface WorkflowDefinition<
  Model extends WorkflowModel,
  Field extends WorkflowField<Model>,
  Status extends StatusOf<Model, Field>,
  Schemas extends Record<string, unknown>,
> {
  readonly key: string;
  readonly model: Model;
  readonly field: Field;
  readonly since?: SinceField<Model>;
  readonly initial: NoInfer<Status>;
  readonly statuses: Readonly<Record<Status, WorkflowStatus>>;
  readonly transitions: TransitionDefinitions<Model, NoInfer<Status>, Schemas>;
}

export interface Workflow<
  Model extends WorkflowModel = WorkflowModel,
  Status extends string = string,
  Transition extends string = string,
> {
  readonly key: string;
  readonly module: string;
  readonly model: Model;
  readonly field: string;
  readonly since?: string;
  readonly initial: Status;
  readonly statuses: Readonly<Record<Status, WorkflowStatus>>;
  readonly transitions: Readonly<
    Record<Transition, WorkflowTransition<Model, Status>>
  >;
}

const KEY_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+$/;
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const fieldsByKey = new Map<string, string>();

type DefinitionParts = Pick<
  Workflow,
  "key" | "field" | "since" | "initial" | "statuses" | "transitions"
>;

function firstProblem<Part>(
  parts: Readonly<Record<string, Part>>,
  problemOf: (name: string, part: Part) => string | undefined,
): string | undefined {
  return Object.entries(parts)
    .map(([name, part]) => problemOf(name, part))
    .find((problem) => problem !== undefined);
}

function daysProblem(
  setting: "afterDays" | "remindAfterDays",
  name: string,
  days: number | undefined,
): string | undefined {
  return days === undefined || (Number.isInteger(days) && days >= 1)
    ? undefined
    : `${setting} of ${name} must be a whole number of at least 1`;
}

function directionProblem(
  name: string,
  { from, to }: WorkflowTransition,
  statuses: Workflow["statuses"],
): string | undefined {
  if (from.length === 0) {
    return `transition ${name} needs at least one status in from`;
  }
  if (from.includes(to)) {
    return `transition ${name} must change the status`;
  }
  if (statuses[to].retired) {
    return `transition ${name} cannot lead to retired status ${to}`;
  }
  return undefined;
}

function isDecided({ decision, approvals }: WorkflowTransition): boolean {
  return decision === true || approvals !== undefined;
}

function externalProblem(
  name: string,
  { external, permission, approvals, afterDays, decision }: WorkflowTransition,
): string | undefined {
  if (external === undefined) {
    return undefined;
  }
  const inside = {
    permission: permission ?? undefined,
    approvals,
    afterDays,
    decision,
  };
  const joined = Object.entries(inside).find(
    ([, value]) => value !== undefined,
  );
  return joined === undefined
    ? undefined
    : `transition ${name} is external and cannot have ${joined[0]}`;
}

function automaticProblem(
  name: string,
  { afterDays, approvals, reason, decision }: WorkflowTransition,
): string | undefined {
  if (afterDays === undefined) {
    return undefined;
  }
  if (approvals !== undefined || reason === "required") {
    return `transition ${name} is automatic and cannot need approvals or a reason`;
  }
  return decision
    ? `transition ${name} is automatic and cannot be a decision`
    : undefined;
}

function coverageProblem(
  name: string,
  { approvals }: WorkflowTransition,
  { field, since }: DefinitionParts,
): string | undefined {
  const covered = approvals?.covers.find(
    (coveredField) => coveredField === field || coveredField === since,
  );
  return covered === undefined ? undefined : `${name} cannot cover ${covered}`;
}

function inputProblem(
  name: string,
  { input, approvals, afterDays }: WorkflowTransition,
): string | undefined {
  if (input === undefined) {
    return undefined;
  }
  if (approvals !== undefined) {
    return `${name} cannot have input and approvals`;
  }
  if (afterDays !== undefined) {
    return `${name} is automatic and cannot have input`;
  }
  const hidden = input.fields === undefined ? undefined : hiddenField(input);
  if (hidden !== undefined) {
    return `${name} cannot show field ${hidden}; use form: "custom"`;
  }
  const unseen = input.fields === undefined ? undefined : unseenValue(input);
  if (unseen !== undefined) {
    return `${name} cannot use the ${unseen}, because the dialog does not show it; use form: "custom"`;
  }
  const secret = keptSecret(input);
  return secret === undefined
    ? undefined
    : `${name} cannot keep ${secret}: the name looks like a secret; rename the field`;
}

function transitionProblem(
  name: string,
  transition: WorkflowTransition,
  definition: DefinitionParts,
): string | undefined {
  const external = externalProblem(name, transition);
  if (external !== undefined) {
    return external;
  }
  const waits = isDecided(transition) || transition.afterDays !== undefined;
  if (waits && definition.since === undefined) {
    return `transition ${name} needs since`;
  }
  return (
    directionProblem(name, transition, definition.statuses) ??
    daysProblem("afterDays", name, transition.afterDays) ??
    automaticProblem(name, transition) ??
    coverageProblem(name, transition, definition) ??
    inputProblem(name, transition)
  );
}

function statusProblem(
  name: string,
  { remindAfterDays }: WorkflowStatus,
  { since, transitions }: DefinitionParts,
): string | undefined {
  if (remindAfterDays === undefined) {
    return undefined;
  }
  if (since === undefined) {
    return `status ${name} needs since`;
  }
  const somebodyDecides = Object.values(transitions).some(
    (transition) => transition.from.includes(name) && isDecided(transition),
  );
  return (
    daysProblem("remindAfterDays", name, remindAfterDays) ??
    (somebodyDecides
      ? undefined
      : `nobody decides in status ${name}, so remindAfterDays has no effect`)
  );
}

function definitionProblem(definition: DefinitionParts): string | undefined {
  const { key, initial, statuses, transitions } = definition;
  if (!KEY_PATTERN.test(key)) {
    return "the key must look like <module>.<name>";
  }
  const names = [...Object.keys(statuses), ...Object.keys(transitions)];
  if (!names.every((name) => NAME_PATTERN.test(name))) {
    return "use letters, digits, - and _ in names, up to 64 characters";
  }
  if (statuses[initial].retired) {
    return `retired status ${initial} cannot be initial`;
  }
  return (
    firstProblem(transitions, (name, transition) =>
      transitionProblem(name, transition, definition),
    ) ??
    firstProblem(statuses, (name, status) =>
      statusProblem(name, status, definition),
    )
  );
}

function conflictProblem(key: string, field: string): string | undefined {
  // WHY: a dev-server reload evaluates a changed definition file again.
  if (process.env.NODE_ENV === "development") {
    return undefined;
  }
  const known = fieldsByKey.get(key);
  return known === undefined || known === field
    ? undefined
    : "two definitions use this key";
}

export function defineWorkflow<
  const Model extends WorkflowModel,
  const Field extends WorkflowField<Model>,
  const Status extends StatusOf<Model, Field>,
  const Schemas extends Record<string, unknown>,
>({
  key,
  model,
  field,
  since,
  initial,
  statuses,
  transitions: definedTransitions,
}: WorkflowDefinition<Model, Field, Status, Schemas>): Workflow<
  Model,
  Status,
  keyof Schemas & string
> {
  const transitions = definedTransitions as Workflow<
    Model,
    Status,
    keyof Schemas & string
  >["transitions"];
  const modelField = `${model}.${field}`;
  const problem =
    definitionProblem({ key, field, since, initial, statuses, transitions }) ??
    conflictProblem(key, modelField);
  if (problem !== undefined) {
    throw new Error(`workflow ${key}: ${problem}`);
  }
  fieldsByKey.set(key, modelField);
  return Object.freeze({
    key,
    module: key.slice(0, key.indexOf(".")),
    model,
    field,
    since,
    initial,
    statuses,
    transitions,
  });
}
