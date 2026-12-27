import { DEFAULT_TIMEZONE, isIanaTimeZone } from "@/shared/lib/timezone";

export function computerTimezone({
  detected = DEFAULT_TIMEZONE,
  appTimezone,
}: {
  detected: string | undefined;
  appTimezone: string | undefined;
}): string | null {
  const projectHasDecided = appTimezone !== undefined;
  if (
    projectHasDecided ||
    detected === DEFAULT_TIMEZONE ||
    !isIanaTimeZone(detected)
  ) {
    return null;
  }
  return detected;
}
