import type { OrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone } from "@/shared/lib/timezone";
import type { DevtoolsFlag } from "../contracts/flag-pages.types";
import { APP_STATES, explainValue } from "../effective-value";
import { flagsByKey } from "../registry";
import { isPastRemoval } from "../removal";

export async function flagsOfOrganization({
  organizationId,
  timezone,
}: Pick<OrgContext, "organizationId" | "timezone">): Promise<DevtoolsFlag[]> {
  const [appValues, organizationValues] = await Promise.all([
    prisma.featureFlagValue.findMany(),
    prisma.featureFlagOrganizationValue.findMany({ where: { organizationId } }),
  ]);
  const states = new Map(appValues.map(({ key, state }) => [key, state]));
  const own = new Map(
    organizationValues.map(({ key, enabled }) => [key, enabled]),
  );
  const today = calendarDayInTimeZone(new Date(), timezone);
  return flagsByKey().map((flag) => ({
    key: flag.key,
    ...explainValue(flag, {
      app: APP_STATES.find((state) => state === states.get(flag.key)),
      organization: own.get(flag.key),
    }),
    removeBy: flag.removeBy ?? null,
    isPastRemoval: isPastRemoval(flag, today),
  }));
}
