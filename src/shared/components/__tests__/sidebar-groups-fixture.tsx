import { useSyncExternalStore, type ComponentProps } from "react";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import type { AccessContext } from "@/shared/lib/auth/permissions";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

export const fixtureModules: ModuleDef[] = [
  {
    key: "users",
    nav: [
      {
        id: "users.list",
        href: "/users",
        labelKey: "nav",
        icon: "users",
        order: 80,
      },
    ],
    routePrefixes: ["/users"],
    roles: ["owner"],
  },
  {
    key: "audit-logs",
    nav: [
      {
        id: "audit-logs.list",
        href: "/audit-log",
        labelKey: "nav",
        icon: "scroll-text",
        order: 90,
      },
    ],
    routePrefixes: ["/audit-log"],
    roles: ["owner", "admin"],
  },
  {
    key: "workspace",
    nav: [
      {
        href: "/dashboard",
        labelKey: "dashboard",
        icon: "layout-dashboard",
        order: 10,
      },
      {
        id: "workspace.reports",
        href: "/reports",
        labelKey: "reports",
        icon: "chart-line",
        order: 20,
      },
      {
        id: "workspace.reports-archive",
        href: "/reports/archive",
        labelKey: "reports-archive",
        icon: "archive",
        order: 21,
      },
      {
        id: "workspace.roles",
        href: "/users/roles",
        labelKey: "roles",
        icon: "shield",
        order: 81,
      },
      {
        id: "workspace.exports",
        href: "/audit-log/exports",
        labelKey: "exports",
        icon: "download",
        order: 95,
      },
    ],
    routePrefixes: ["/dashboard", "/reports"],
  },
];

export const navGroups: NonNullable<GatoConfig["navGroups"]> = {
  settings: {
    label: { en: "Settings", pl: "Ustawienia" },
    icon: "settings",
    order: 90,
    items: ["audit-logs.list", "users.list"],
  },
  records: {
    label: { en: "Records", pl: "Kartoteki" },
    icon: "folder",
    order: 30,
    items: ["workspace.reports-archive", "workspace.roles"],
  },
};

export const gatoConfig: GatoConfig = { navGroups };

export const messages = {
  en: {
    ...coreEn,
    users: { nav: "Users" },
    "audit-logs": { nav: "Audit log" },
    workspace: {
      dashboard: "Dashboard",
      reports: "Reports",
      "reports-archive": "Archive",
      roles: "Roles",
      exports: "Exports",
    },
  },
  pl: {
    ...corePl,
    users: { nav: "Użytkownicy" },
    "audit-logs": { nav: "Dziennik" },
    workspace: {
      dashboard: "Pulpit",
      reports: "Raporty",
      "reports-archive": "Archiwum",
      roles: "Role",
      exports: "Eksporty",
    },
  },
};

export const OWNER: AccessContext = {
  userRole: "user",
  orgRole: "owner",
  memberRole: "owner",
  multiOrg: false,
};
export const ADMIN: AccessContext = {
  ...OWNER,
  orgRole: "admin",
  memberRole: "admin",
};
export const MEMBER: AccessContext = {
  ...OWNER,
  orgRole: "member",
  memberRole: "member",
};

const listeners = new Set<() => void>();
let pathname = "/dashboard";

export function currentPath(): string {
  return pathname;
}

export function setPath(path: string): void {
  pathname = path;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const router = { push: setPath, refresh: () => undefined };

export const routing = {
  Link: ({
    href,
    onClick,
    children,
    ...rest
  }: ComponentProps<"a"> & { href: string }) => (
    <a
      href={href}
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
        setPath(href);
      }}
      {...rest}
    >
      {children}
    </a>
  ),
  redirect: () => undefined,
  usePathname: () => useSyncExternalStore(subscribe, currentPath, currentPath),
  useRouter: () => router,
};
