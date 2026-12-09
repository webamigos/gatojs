import { clientModules } from "@/modules.client.generated";
import {
  can,
  decideModuleAccess,
  type AccessContext,
} from "@/shared/lib/auth/permissions";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import type { ModuleDef, ModuleNavItem } from "./define-module";

export interface NavEntry {
  href: string;
  labelPath: string;
  icon: string;
  order: number;
}

const registry: readonly ModuleDef[] = clientModules;

function canSeeItem(item: ModuleNavItem, context: AccessContext): boolean {
  return item.permission === undefined || can(context, item.permission);
}

export function getNavEntries(
  context: AccessContext,
  modules: readonly ModuleDef[] = registry,
): NavEntry[] {
  const showMembersLabel = context.multiOrg && !isGlobalAdmin(context.userRole);
  return modules
    .filter((moduleDef) => decideModuleAccess(moduleDef, context).allowed)
    .flatMap((moduleDef) =>
      moduleDef.nav
        .filter((item) => canSeeItem(item, context))
        .map((item) => ({
          href: item.href,
          labelPath: `${moduleDef.key}.${
            showMembersLabel && item.multiOrgLabelKey
              ? item.multiOrgLabelKey
              : item.labelKey
          }`,
          icon: item.icon,
          order: item.order,
        })),
    )
    .sort((a, b) => a.order - b.order);
}

export function isActiveEntry(
  pathname: string,
  href: string,
  entries: readonly NavEntry[],
): boolean {
  if (pathname === href) {
    return true;
  }
  if (!pathname.startsWith(`${href}/`)) {
    return false;
  }
  return !entries.some(
    (other) =>
      other.href !== href &&
      other.href.length > href.length &&
      (pathname === other.href || pathname.startsWith(`${other.href}/`)),
  );
}
