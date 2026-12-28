import type {
  GatoConfig,
  GatoScheduleOverride,
} from "@/shared/lib/modules/gato-config";

export const DIGEST_SCHEDULE = "workflows.waiting-digest-daily";

export function digestOverride(
  config: GatoConfig,
): GatoScheduleOverride | null | undefined {
  return config.modules?.workflows?.schedules?.[DIGEST_SCHEDULE];
}

export function isDigestSent({
  config,
  hasJobRuntime,
}: {
  config: GatoConfig;
  hasJobRuntime: boolean;
}): boolean {
  return hasJobRuntime && digestOverride(config)?.enabled === true;
}
