import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  durationLabel,
  isDataRecord,
  recordOf,
  recordsIn,
  textOf,
  textOrNull,
  type DataRecord,
  type RowBadge,
  type ViewMessage,
} from "./message";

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

function stepDuration(step: DataRecord): number | null {
  return typeof step.durationMs === "number" ? step.durationMs : null;
}

function subtitleOf(data: DataRecord): ViewMessage {
  if (data.success === true) {
    return {
      key: "commands.steps",
      values: { count: recordsIn(data.steps).length },
    };
  }
  if (data.failedAt === PERMISSION_STEP) {
    return {
      key: "commands.denied",
      values: { code: textOf(data.code) },
    };
  }
  return {
    key: "commands.failedAt",
    values: { step: textOrNull(data.failedAt) ?? DEFAULT_FAILED_STEP },
  };
}

export function commandRow(entry: DevtoolsEntry): CommandRowView {
  const data = recordOf(entry.data);
  return {
    title: textOf(data.key),
    badge: data.success === true ? "ok" : "failed",
    subtitle: subtitleOf(data),
    durationLabel: durationLabel(entry.durationMs),
  };
}

export function commandSteps(entry: DevtoolsEntry): CommandStepView[] {
  const data = recordOf(entry.data);
  return recordsIn(data.steps).map((step) => ({
    name: textOf(step.name),
    durationLabel: durationLabel(stepDuration(step)),
    changed: step.changed === true,
    failed: data.success !== true && step.name === data.failedAt,
  }));
}

export function commandFailure(
  entry: DevtoolsEntry,
): CommandFailureView | null {
  const data = recordOf(entry.data);
  if (data.success === true) {
    return null;
  }
  const error = textOrNull(data.error);
  const thrown = isDataRecord(data.thrown) ? data.thrown : null;
  const thrownText =
    thrown === null
      ? null
      : `${textOf(thrown.name)}: ${textOf(thrown.message)}`;
  const code = textOrNull(data.code);
  return {
    code,
    message: error ?? thrownText,
    legacy: code === null && error !== null,
  };
}
