import { clientModules } from "@/modules.client.generated";
import {
  can,
  decideModuleAccess,
  type AccessContext,
} from "@/shared/lib/auth/permissions";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import type { PerLocale } from "@/i18n/per-locale";
import type { ModuleDef, ModuleNavItem } from "./define-module";
import type { GatoNavGroup } from "./gato-config-nav";

export interface NavEntry {
  id?: string;
  href: string;
  labelPath: string;
  icon: string;
  order: number;
}

export interface NavGroup {
  id: string;
  label: PerLocale<string>;
  icon: string;
  order: number;
  entries: NavEntry[];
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
          id: item.id,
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

export function getNavTree(
  entries: readonly NavEntry[],
  groups: Record<string, GatoNavGroup> | undefined,
): (NavEntry | NavGroup)[] {
  const navGroups = Object.entries(groups ?? {})
    .map(([id, { label, icon, order, items }]): NavGroup => ({
      id,
      label,
      icon,
      order,
      entries: items.flatMap((item) =>
        entries.filter((entry) => entry.id === item),
      ),
    }))
    .filter((group) => group.entries.length > 0);
  const grouped = new Set(navGroups.flatMap((group) => group.entries));
  const ungrouped = entries.filter((entry) => !grouped.has(entry));
  return [...ungrouped, ...navGroups].sort((a, b) => a.order - b.order);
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
