import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { Workflow } from "./define-workflow";
import {
  DIGEST_SCHEDULE,
  EXPIRY_SCHEDULE,
  isRunning,
  isTurnedOff,
  type DeadlineSchedule,
} from "./services/deadline-schedules";
import { messageAt } from "./services/message-at";

interface Labelled {
  readonly labelKey: string;
}

interface LabelledField extends Labelled {
  readonly options?: Readonly<Record<string, string>>;
}

interface LabelledTransition extends Labelled {
  readonly input?: {
    readonly fields?: Readonly<Record<string, LabelledField>>;
    readonly labels?: Readonly<Record<string, string | undefined>>;
  };
}

interface LabelledWorkflow {
  readonly statuses: Readonly<Record<string, Labelled>>;
  readonly transitions: Readonly<Record<string, LabelledTransition>>;
}

function inputLabelKeys({ input }: LabelledTransition): string[] {
  const { fields = {}, labels = {} } = input ?? {};
  return [
    ...Object.values(fields).flatMap(({ labelKey, options = {} }) => [
      labelKey,
      ...Object.values(options),
    ]),
    ...Object.values(labels).filter((labelKey) => labelKey !== undefined),
  ];
}

export function missingWorkflowMessages(
  { statuses, transitions }: LabelledWorkflow,
  messages: Readonly<Record<string, unknown>>,
): string[] {
  const labelKeys = [
    ...[...Object.values(statuses), ...Object.values(transitions)].map(
      ({ labelKey }) => labelKey,
    ),
    ...Object.values(transitions).flatMap(inputLabelKeys),
  ];
  return [...new Set(labelKeys)]
    .filter((labelKey) => typeof messageAt(messages, labelKey) !== "string")
    .sort();
}

type WorkflowDeadlines = Pick<Workflow, "key" | "statuses" | "transitions">;

interface ProjectDeadlines {
  readonly workflows: readonly WorkflowDeadlines[];
  readonly config: GatoConfig;
  readonly hasJobRuntime: boolean;
}

function hasReminder({ statuses }: WorkflowDeadlines): boolean {
  return Object.values(statuses).some(
    ({ remindAfterDays }) => remindAfterDays !== undefined,
  );
}

function hasAutomaticTransition({ transitions }: WorkflowDeadlines): boolean {
  return Object.values(transitions).some(
    ({ afterDays }) => afterDays !== undefined,
  );
}

const deadlines: readonly {
  schedule: DeadlineSchedule;
  isUsedBy: (workflow: WorkflowDeadlines) => boolean;
}[] = [
  { schedule: DIGEST_SCHEDULE, isUsedBy: hasReminder },
  { schedule: EXPIRY_SCHEDULE, isUsedBy: hasAutomaticTransition },
];

export function silentDeadlines({
  workflows,
  config,
  hasJobRuntime,
}: ProjectDeadlines): string[] {
  return deadlines
    .filter(
      ({ schedule }) =>
        !isTurnedOff(schedule, config) &&
        !isRunning(schedule, { config, hasJobRuntime }),
    )
    .flatMap(({ schedule, isUsedBy }) =>
      workflows.filter(isUsedBy).map(({ key }) => `${key}: ${schedule}`),
    );
}
