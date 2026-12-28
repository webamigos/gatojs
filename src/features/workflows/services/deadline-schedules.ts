import type {
  GatoConfig,
  GatoScheduleOverride,
} from "@/shared/lib/modules/gato-config";

export const DIGEST_SCHEDULE = "workflows.waiting-digest-daily";
export const EXPIRY_SCHEDULE = "workflows.expire-overdue";

export type DeadlineSchedule = typeof DIGEST_SCHEDULE | typeof EXPIRY_SCHEDULE;

interface ProjectSchedules {
  config: GatoConfig;
  hasJobRuntime: boolean;
}

function overrideOf(
  schedule: DeadlineSchedule,
  config: GatoConfig,
): GatoScheduleOverride | null | undefined {
  return config.modules?.workflows?.schedules?.[schedule];
}

export function isTurnedOff(
  schedule: DeadlineSchedule,
  config: GatoConfig,
): boolean {
  const override = overrideOf(schedule, config);
  return override === null || override?.enabled === false;
}

export function isRunning(
  schedule: DeadlineSchedule,
  { config, hasJobRuntime }: ProjectSchedules,
): boolean {
  return hasJobRuntime && overrideOf(schedule, config)?.enabled === true;
}
