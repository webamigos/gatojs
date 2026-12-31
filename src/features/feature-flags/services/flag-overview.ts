import { defaultLocale, type Locale } from "@/i18n/config";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { FlagOverview } from "../contracts/flag-pages.types";
import type { Flag } from "../define-flag";
import { isAppState } from "../effective-value";
import { flagLabel } from "../flag-label";
import { isPastRemoval } from "../removal";

interface FlagOverviewInput {
  state: string | undefined;
  organizations: number;
  locale: Locale;
  timezone: string;
}

export function flagOverview(
  flag: Flag,
  { state, organizations, locale, timezone }: FlagOverviewInput,
): FlagOverview {
  return {
    key: flag.key,
    label: flagLabel(flag, locale, defaultLocale),
    state: state !== undefined && isAppState(state) ? state : "default",
    default: flag.default,
    organizations,
    removeBy: flag.removeBy ?? null,
    isPastRemoval: isPastRemoval(
      flag,
      calendarDayInTimeZone(new Date(), timezone),
    ),
  };
}
