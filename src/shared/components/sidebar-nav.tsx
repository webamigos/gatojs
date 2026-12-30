"use client";

import { useId, useMemo, useState } from "react";
import { Box, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import gatoConfig from "@/gato.config";
import { defaultLocale } from "@/i18n/config";
import { Link, usePathname } from "@/i18n/routing";
import { navIcons } from "@/nav-icons.generated";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import {
  getNavEntries,
  getNavTree,
  isActiveEntry,
  type NavEntry,
  type NavGroup,
} from "@/shared/lib/modules/nav";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/shared/lib/utils";

const ROW = "flex items-center rounded-lg text-sm transition-colors";
const WIDE_ROW = "gap-3 px-3 py-2";
const NARROW_ROW = "justify-center px-2 py-2";
const CURRENT_ROW =
  "bg-sidebar-primary font-semibold text-sidebar-primary-foreground";
const OTHER_ROW =
  "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";
const CURRENT_MENU_ROW = "bg-accent font-semibold text-accent-foreground";
const OTHER_MENU_ROW =
  "text-popover-foreground hover:bg-accent hover:text-accent-foreground";

function NavIcon({ name }: { name: string }) {
  const Icon = Object.hasOwn(navIcons, name) ? navIcons[name] : Box;
  return <Icon className="h-4 w-4 shrink-0" />;
}

function textFor(
  label: Partial<Record<string, string>>,
  locale: string,
): string | undefined {
  return label[locale] ?? label[defaultLocale];
}

function useGroupLabel({ id, label }: NavGroup): string {
  return textFor(label, useLocale()) ?? id;
}

function hasPage(group: NavGroup, activeHref: string | undefined): boolean {
  return group.entries.some(({ href }) => href === activeHref);
}

interface SidebarNavInput {
  accessContext: AccessContext;
  rememberedGroups: readonly string[];
  rememberGroup: (id: string, open: boolean) => void;
}

export interface SidebarNavState {
  tree: (NavEntry | NavGroup)[];
  activeHref: string | undefined;
  isGroupOpen: (id: string) => boolean;
  toggleGroup: (id: string) => void;
}

export function useSidebarNav({
  accessContext,
  rememberedGroups,
  rememberGroup,
}: SidebarNavInput): SidebarNavState {
  const pathname = usePathname();
  const { userRole, orgRole, memberRole, multiOrg } = accessContext;
  const { entries, tree } = useMemo(() => {
    const visible = getNavEntries({ userRole, orgRole, memberRole, multiOrg });
    return {
      entries: visible,
      tree: getNavTree(visible, gatoConfig.navGroups),
    };
  }, [userRole, orgRole, memberRole, multiOrg]);

  const activeHref = entries.find(({ href }) =>
    isActiveEntry(pathname, href, entries),
  )?.href;
  const groupsOfPage = tree
    .filter((node) => "entries" in node)
    .filter((group) => hasPage(group, activeHref))
    .map(({ id }) => id);

  const [groupsOpenedByPage, setGroupsOpenedByPage] = useState(groupsOfPage);
  const [lastActiveHref, setLastActiveHref] = useState(activeHref);
  if (activeHref !== lastActiveHref) {
    setLastActiveHref(activeHref);
    setGroupsOpenedByPage([
      ...new Set([...groupsOpenedByPage, ...groupsOfPage]),
    ]);
  }

  const isGroupOpen = (id: string) =>
    rememberedGroups.includes(id) || groupsOpenedByPage.includes(id);

  function toggleGroup(id: string) {
    const open = !isGroupOpen(id);
    if (!open) {
      setGroupsOpenedByPage((ids) => ids.filter((other) => other !== id));
    }
    rememberGroup(id, open);
  }

  return { tree, activeHref, isGroupOpen, toggleGroup };
}

interface EntryLinkProps {
  entry: NavEntry;
  isCurrent: boolean;
  iconOnly?: boolean;
  className: string;
  onNavigate: () => void;
}

function EntryLink({
  entry,
  isCurrent,
  iconOnly = false,
  className,
  onNavigate,
}: EntryLinkProps) {
  const t = useTranslations();
  const label = t(entry.labelPath);
  return (
    <Link
      href={entry.href}
      title={iconOnly ? label : undefined}
      onClick={onNavigate}
      aria-current={isCurrent ? "page" : undefined}
      className={cn(ROW, className)}
    >
      <NavIcon name={entry.icon} />
      {!iconOnly && label}
    </Link>
  );
}

interface GroupProps {
  group: NavGroup;
  activeHref: string | undefined;
  onNavigate: () => void;
}

interface WideGroupProps extends GroupProps {
  isOpen: boolean;
  onToggle: () => void;
}

function WideGroup({
  group,
  activeHref,
  isOpen,
  onToggle,
  onNavigate,
}: WideGroupProps) {
  const label = useGroupLabel(group);
  const listId = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={onToggle}
        className={cn(ROW, WIDE_ROW, OTHER_ROW, "w-full text-left")}
      >
        <NavIcon name={group.icon} />
        <span className="min-w-0 flex-1">{label}</span>
        <ChevronRight
          aria-hidden
          className={cn(
            "h-4 w-4 shrink-0 motion-safe:transition-transform",
            isOpen && "rotate-90",
          )}
        />
      </button>
      <ul
        id={listId}
        hidden={!isOpen}
        className="mt-1 ml-5 space-y-1 border-l border-sidebar-border pl-2"
      >
        {group.entries.map((entry) => {
          const isCurrent = entry.href === activeHref;
          return (
            <li key={entry.href}>
              <EntryLink
                entry={entry}
                isCurrent={isCurrent}
                className={cn(WIDE_ROW, isCurrent ? CURRENT_ROW : OTHER_ROW)}
                onNavigate={onNavigate}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function NarrowGroup({ group, activeHref, onNavigate }: GroupProps) {
  const label = useGroupLabel(group);
  const [menuOpen, setMenuOpen] = useState(false);
  const isCurrentGroup = hasPage(group, activeHref);

  function handleNavigate() {
    setMenuOpen(false);
    onNavigate();
  }

  return (
    <Popover open={menuOpen} onOpenChange={setMenuOpen}>
      <PopoverTrigger
        aria-label={label}
        aria-current={isCurrentGroup ? "true" : undefined}
        title={label}
        className={cn(
          ROW,
          NARROW_ROW,
          "w-full",
          isCurrentGroup ? CURRENT_ROW : OTHER_ROW,
        )}
      >
        <NavIcon name={group.icon} />
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        className="max-h-(--available-height) w-56 gap-1 overflow-x-hidden overflow-y-auto p-1 motion-reduce:data-closed:animate-none motion-reduce:data-open:animate-none"
      >
        <PopoverTitle className="px-3 py-2">{label}</PopoverTitle>
        <ul className="space-y-1">
          {group.entries.map((entry) => {
            const isCurrent = entry.href === activeHref;
            return (
              <li key={entry.href}>
                <EntryLink
                  entry={entry}
                  isCurrent={isCurrent}
                  className={cn(
                    WIDE_ROW,
                    isCurrent ? CURRENT_MENU_ROW : OTHER_MENU_ROW,
                  )}
                  onNavigate={handleNavigate}
                />
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

interface SidebarNavProps {
  nav: SidebarNavState;
  collapsed: boolean;
  onNavigate: () => void;
}

export function SidebarNav({ nav, collapsed, onNavigate }: SidebarNavProps) {
  const t = useTranslations("sidebar");
  const { tree, activeHref, isGroupOpen, toggleGroup } = nav;

  return (
    <nav aria-label={t("main-menu")} className="flex-1 space-y-1">
      {tree.map((node) => {
        if (!("entries" in node)) {
          const isCurrent = node.href === activeHref;
          return (
            <EntryLink
              key={node.href}
              entry={node}
              isCurrent={isCurrent}
              iconOnly={collapsed}
              className={cn(
                collapsed ? NARROW_ROW : WIDE_ROW,
                isCurrent ? CURRENT_ROW : OTHER_ROW,
              )}
              onNavigate={onNavigate}
            />
          );
        }
        return collapsed ? (
          <NarrowGroup
            key={node.id}
            group={node}
            activeHref={activeHref}
            onNavigate={onNavigate}
          />
        ) : (
          <WideGroup
            key={node.id}
            group={node}
            activeHref={activeHref}
            isOpen={isGroupOpen(node.id)}
            onToggle={() => toggleGroup(node.id)}
            onNavigate={onNavigate}
          />
        );
      })}
    </nav>
  );
}
