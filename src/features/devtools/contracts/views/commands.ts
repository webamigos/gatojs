import type {
  CommandEntryData,
  DevtoolsEntry,
} from "@/shared/lib/devtools/kinds";
import { durationLabel, type RowBadge, type ViewMessage } from "./message";

const PERMISSION_STEP = "permission";
const DEFAULT_FAILED_STEP = "run";

export type CommandRowView = {
  title: string;
  badge: RowBadge;
  subtitle: ViewMessage;
  durationLabel: string;
};

export type CommandStepView = {
  name: string;
  durationLabel: string;
  changed: boolean;
  failed: boolean;
};

export type CommandFailureView = {
  code: string | null;
  message: string | null;
  legacy: boolean;
};

function dataOf(entry: DevtoolsEntry): CommandEntryData {
  return entry.data as CommandEntryData;
}

function subtitleOf(data: CommandEntryData): ViewMessage {
  if (data.success) {
    return { key: "commands.steps", values: { count: data.steps.length } };
  }
  if (data.failedAt === PERMISSION_STEP) {
    return { key: "commands.denied", values: { code: data.code ?? "" } };
  }
  return {
    key: "commands.failedAt",
    values: { step: data.failedAt ?? DEFAULT_FAILED_STEP },
  };
}

export function commandRow(entry: DevtoolsEntry): CommandRowView {
  const data = dataOf(entry);
  return {
    title: data.key,
    badge: data.success ? "ok" : "failed",
    subtitle: subtitleOf(data),
    durationLabel: durationLabel(entry.durationMs),
  };
}

export function commandSteps(entry: DevtoolsEntry): CommandStepView[] {
  const data = dataOf(entry);
  return data.steps.map((step) => ({
    name: step.name,
    durationLabel: durationLabel(step.durationMs),
    changed: step.changed === true,
    failed: !data.success && step.name === data.failedAt,
  }));
}

export function commandFailure(
  entry: DevtoolsEntry,
): CommandFailureView | null {
  const data = dataOf(entry);
  if (data.success) {
    return null;
  }
  const thrownText =
    data.thrown === null ? null : `${data.thrown.name}: ${data.thrown.message}`;
  return {
    code: data.code,
    message: data.error ?? thrownText,
    legacy: data.code === null && data.error !== null,
  };
}
