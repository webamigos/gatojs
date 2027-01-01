import { defaultLocale, type Locale } from "@/i18n/config";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { FlagOverview } from "../contracts/flag-pages.types";
import type { Flag } from "../define-flag";
import { APP_STATES } from "../effective-value";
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
    state: APP_STATES.find((known) => known === state) ?? "default",
    default: flag.default,
    organizations,
    removeBy: flag.removeBy ?? null,
    isPastRemoval: isPastRemoval(
      flag,
      calendarDayInTimeZone(new Date(), timezone),
    ),
  };
}
