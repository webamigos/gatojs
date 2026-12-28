import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { Workflow } from "./define-workflow";
import {
  DIGEST_SCHEDULE,
  digestOverride,
  isDigestSent,
} from "./services/digest-schedule";
import { messageAt } from "./services/message-at";

interface Labelled {
  readonly labelKey: string;
}

interface LabelledWorkflow {
  readonly statuses: Readonly<Record<string, Labelled>>;
  readonly transitions: Readonly<Record<string, Labelled>>;
}

export function missingWorkflowMessages(
  { statuses, transitions }: LabelledWorkflow,
  messages: Readonly<Record<string, unknown>>,
): string[] {
  const labelKeys = [
    ...Object.values(statuses),
    ...Object.values(transitions),
  ].map(({ labelKey }) => labelKey);
  return [...new Set(labelKeys)]
    .filter((labelKey) => typeof messageAt(messages, labelKey) !== "string")
    .sort();
}

interface ProjectDeadlines {
  readonly workflows: readonly Pick<Workflow, "key" | "statuses">[];
  readonly config: GatoConfig;
  readonly hasJobRuntime: boolean;
}

function hasReminder({ statuses }: Pick<Workflow, "statuses">): boolean {
  return Object.values(statuses).some(
    ({ remindAfterDays }) => remindAfterDays !== undefined,
  );
}

function isTurnedOff(config: GatoConfig): boolean {
  const override = digestOverride(config);
  return override === null || override?.enabled === false;
}

export function silentDeadlines({
  workflows,
  config,
  hasJobRuntime,
}: ProjectDeadlines): string[] {
  if (isTurnedOff(config) || isDigestSent({ config, hasJobRuntime })) {
    return [];
  }
  return workflows
    .filter(hasReminder)
    .map(({ key }) => `${key}: ${DIGEST_SCHEDULE}`);
}
