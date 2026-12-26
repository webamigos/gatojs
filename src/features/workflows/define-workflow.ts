import type { PermissionKey } from "@/extension-points.generated";
import type { Prisma } from "@/generated/prisma/client";
import type { prisma } from "@/shared/lib/prisma";
import type { StatusTransition } from "./contracts/transition.schemas";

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
}

export interface WorkflowTransition<
  Model extends WorkflowModel = WorkflowModel,
  Status extends string = string,
> {
  readonly from: readonly Status[];
  readonly to: Status;
  readonly permission: PermissionKey | null;
  readonly labelKey: string;
  readonly reason?: "required" | "optional";
  readonly destructive?: true;
  readonly blockedWhenImpersonating?: true;
  refuse?(
    record: RecordOf<Model>,
    actor: { userId: string | null },
  ): string | null;
  onTransition?(
    tx: WorkflowTransaction,
    change: StatusTransition,
    actor: { organizationId: string; actorUserId: string | null },
  ): Promise<void>;
}

export interface WorkflowDefinition<
  Model extends WorkflowModel,
  Field extends WorkflowField<Model>,
  Status extends StatusOf<Model, Field>,
  Transition extends string,
> {
  readonly key: string;
  readonly model: Model;
  readonly field: Field;
  readonly initial: NoInfer<Status>;
  readonly statuses: Readonly<Record<Status, WorkflowStatus>>;
  readonly transitions: Readonly<
    Record<Transition, WorkflowTransition<Model, NoInfer<Status>>>
  >;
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
  readonly initial: Status;
  readonly statuses: Readonly<Record<Status, WorkflowStatus>>;
  readonly transitions: Readonly<
    Record<Transition, WorkflowTransition<Model, Status>>
  >;
}

const KEY_PATTERN = /^[a-z0-9-]+\.[a-z0-9-]+$/;
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const fieldsByKey = new Map<string, string>();

function transitionProblem(
  name: string,
  { from, to }: Pick<WorkflowTransition, "from" | "to">,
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

function definitionProblem({
  key,
  initial,
  statuses,
  transitions,
}: Pick<Workflow, "key" | "initial" | "statuses" | "transitions">):
  string | undefined {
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
  return Object.entries(transitions)
    .map(([name, transition]) => transitionProblem(name, transition, statuses))
    .find((problem) => problem !== undefined);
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
  const Transition extends string,
>({
  key,
  model,
  field,
  initial,
  statuses,
  transitions,
}: WorkflowDefinition<Model, Field, Status, Transition>): Workflow<
  Model,
  Status,
  Transition
> {
  const modelField = `${model}.${field}`;
  const problem =
    definitionProblem({ key, initial, statuses, transitions }) ??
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
    initial,
    statuses,
    transitions,
  });
}
