import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import type { Locale } from "@/i18n/config";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import {
  readPage,
  textSchema,
  toRecord,
  valueOrUndefined,
} from "@/shared/lib/list/list-params";
import { loadPage, type ListGroup } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type {
  FlagDetails,
  FlagOrganization,
} from "../../contracts/flag-pages.types";
import type { Flag } from "../../define-flag";
import { effectiveValue, type AppState } from "../../effective-value";
import { registeredFlags } from "../../registry";
import { flagOverview } from "../flag-overview";

export type {
  FlagDetails,
  FlagOrganization,
} from "../../contracts/flag-pages.types";

const PAGE_SIZE = 20;

function organizationGroup(
  flag: Flag,
  app: AppState | undefined,
  where: Prisma.OrganizationWhereInput,
): ListGroup<FlagOrganization> {
  return {
    count: async () => prisma.organization.count({ where }),
    find: async (window) => {
      const organizations = await prisma.organization.findMany({
        ...window,
        where,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: {
          id: true,
          name: true,
          featureFlagValues: {
            where: { key: flag.key },
            select: { enabled: true, note: true },
          },
        },
      });
      return organizations.map(({ id, name, featureFlagValues: [own] }) => ({
        id,
        name,
        value: choiceOf(own?.enabled),
        note: own?.note ?? null,
        isOn: effectiveValue(flag, { app, organization: own?.enabled }),
      }));
    },
  };
}

function choiceOf(enabled: boolean | undefined): FlagOrganization["value"] {
  if (enabled === undefined) {
    return "default";
  }
  return enabled ? "on" : "off";
}

export async function getFlagDetailsQuery(
  key: string,
  input: unknown,
  locale: Locale,
): Promise<FlagDetails | null> {
  const { timezone } = await requireModuleAccess("feature-flags");
  const flag = registeredFlags().find((known) => known.key === key);
  if (flag === undefined) {
    return null;
  }
  const raw = toRecord(input);
  const { page, pageSize } = readPage(raw, {
    pageSizes: [PAGE_SIZE],
    defaultPageSize: PAGE_SIZE,
  });
  const search = valueOrUndefined(textSchema, raw.search);
  const saved = await prisma.featureFlagValue.findUnique({
    where: { key },
    select: {
      state: true,
      note: true,
      updatedAt: true,
      updatedBy: { select: { name: true } },
    },
  });

  return withoutTenantScope(
    "feature-flags: a global admin sees the values of all organizations",
    async () => {
      const organizations = await prisma.featureFlagOrganizationValue.count({
        where: { key },
      });
      const overview = flagOverview(flag, {
        state: saved?.state,
        organizations,
        locale,
        timezone,
      });
      const app = overview.state === "default" ? undefined : overview.state;
      const name = search === undefined ? undefined : containsText(search);
      return {
        ...overview,
        note: saved?.note ?? null,
        permanent: flag.permanent ?? null,
        updatedAt: saved?.updatedAt ?? null,
        updatedBy: saved?.updatedBy?.name ?? null,
        list: await loadPage({
          page,
          pageSize,
          groups: [
            organizationGroup(flag, app, {
              name,
              featureFlagValues: { some: { key } },
            }),
            organizationGroup(flag, app, {
              name,
              featureFlagValues: { none: { key } },
            }),
          ],
        }),
      };
    },
  );
}
