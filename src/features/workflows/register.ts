import type { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type {
  EventSchema,
  KnownEvents,
  UserEventSchema,
} from "@/shared/lib/events/define-events";
import type { StatusTransition } from "./contracts/transition.schemas";
import type { RecordOf, Workflow, WorkflowModel } from "./define-workflow";

type CarriesTransition<Schema extends EventSchema> = [
  z.input<Schema>,
  StatusTransition,
] extends [StatusTransition, z.input<Schema>]
  ? true
  : false;

export type TransitionEventOf<Events> = {
  [Name in keyof Events & string]: Events[Name] extends UserEventSchema
    ? never
    : Events[Name] extends EventSchema
      ? CarriesTransition<Events[Name]> extends true
        ? Name
        : never
      : never;
}[keyof Events & string];

export type TransitionEventName = TransitionEventOf<KnownEvents>;

type WhereOf<Model extends WorkflowModel> = NonNullable<
  Prisma.TypeMap["model"][Model]["operations"]["findMany"]["args"]["where"]
>;

// WHY: an inferred Where is not checked for unknown fields, so a typo would pass.
type OnlyKnown<Where, Known> = [Exclude<keyof Where, keyof Known>] extends [
  never,
]
  ? Where
  : Where & { [Field in Exclude<keyof Where, keyof Known>]: never };

export interface WorkflowRegistration<
  Model extends WorkflowModel,
  Where extends WhereOf<Model> = WhereOf<Model>,
> {
  readonly workflow: Workflow<Model>;
  readonly labelKey: string;
  readonly event: TransitionEventName;
  describe(record: RecordOf<Model>): { label: string; href: string };
  where?(actor: { userId: string | null }): OnlyKnown<Where, WhereOf<Model>>;
}

export interface RegisteredWorkflow {
  readonly workflow: Workflow;
  readonly labelKey: string;
  readonly event: TransitionEventName;
  describe(record: RecordOf<WorkflowModel>): { label: string; href: string };
  where?(actor: { userId: string | null }): WhereOf<WorkflowModel>;
}

export function registered<
  Model extends WorkflowModel,
  Where extends WhereOf<Model>,
>(entry: WorkflowRegistration<Model, Where>): RegisteredWorkflow {
  return entry;
}

export function defineWorkflows(
  entries: readonly RegisteredWorkflow[],
): readonly RegisteredWorkflow[] {
  return entries;
}
