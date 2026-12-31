import "server-only";

import type { Locale } from "@/i18n/config";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { FlagsOverview } from "../../contracts/flag-pages.types";
import { registeredFlags } from "../../registry";
import { flagOverview } from "../flag-overview";

export type {
  AppStateChoice,
  FlagOverview,
  FlagsOverview,
} from "../../contracts/flag-pages.types";

export async function getFlagsOverviewQuery(
  locale: Locale,
): Promise<FlagsOverview> {
  const { timezone } = await requireModuleAccess("feature-flags");
  const [appValues, organizationCounts] = await Promise.all([
    prisma.featureFlagValue.findMany({ select: { key: true, state: true } }),
    withoutTenantScope(
      "feature-flags: a global admin sees how many organizations have an own value",
      async () =>
        prisma.featureFlagOrganizationValue.groupBy({
          by: ["key"],
          _count: { _all: true },
        }),
    ),
  ]);
  const states = new Map(appValues.map(({ key, state }) => [key, state]));
  const counts = new Map(
    organizationCounts.map(({ key, _count }) => [key, _count._all]),
  );
  const organizationsOf = (key: string) => counts.get(key) ?? 0;

  const flags = registeredFlags().toSorted((a, b) => (a.key < b.key ? -1 : 1));
  const keysInCode = new Set(flags.map(({ key }) => key));
  const savedKeys = new Set([...states.keys(), ...counts.keys()]);

  return {
    flags: flags.map((flag) =>
      flagOverview(flag, {
        state: states.get(flag.key),
        organizations: organizationsOf(flag.key),
        locale,
        timezone,
      }),
    ),
    leftovers: [...savedKeys]
      .filter((key) => !keysInCode.has(key))
      .toSorted()
      .map((key) => ({ key, organizations: organizationsOf(key) })),
  };
}
