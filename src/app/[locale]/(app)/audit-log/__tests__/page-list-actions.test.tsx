import { cloneElement, isValidElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { moduleSlots, mockRequireModuleAccess } = vi.hoisted(() => ({
  moduleSlots: [] as Record<string, unknown>[],
  mockRequireModuleAccess: vi.fn(),
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getLocale: vi.fn(async () => "en"),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/modules.generated", () => ({ moduleSlots }));
vi.mock("@/modules.data.generated", () => ({
  modules: [{ key: "reports", nav: [], routePrefixes: [] }],
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: mockRequireModuleAccess,
}));
vi.mock("@/features/audit-logs/services/queries/audit-log-queries", () => ({
  listAuditLogsQuery: async () => ({ items: [] }),
}));
vi.mock(
  "@/features/audit-logs/services/queries/audit-log-actor-queries",
  () => ({ findAuditLogActorQuery: async () => null }),
);
vi.mock(
  "@/features/audit-logs/services/queries/account-audit-log-queries",
  () => ({ listAccountAuditLogsQuery: async () => ({ items: [] }) }),
);
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn(), Link: "a" }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/features/audit-logs/components/audit-log-view", () => ({
  AuditLogView: () => <section aria-label="entries of the organization" />,
}));
vi.mock("@/features/audit-logs/components/audit-log-tabs", () => ({
  AuditLogTabs: () => <nav aria-label="tabs" />,
}));
vi.mock("@/features/audit-logs/components/account-audit-log-view", () => ({
  AccountAuditLogView: () => <section aria-label="entries of the accounts" />,
}));

import { Slot } from "@/shared/components/slot";
import AuditLogPage from "../page";

function ReportButton({ list }: { list: string }) {
  return <button type="button">Report of {list}</button>;
}

function contribute(roles?: readonly string[]) {
  moduleSlots.splice(0, moduleSlots.length, {
    slot: "app.list.actions",
    id: "reports.button",
    priority: 10,
    roles,
    component: async () => ({ default: ReportButton }),
    module: "reports",
    kind: "server",
  });
}

async function resolveSlots(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) {
    return Promise.all(node.map((child: ReactNode) => resolveSlots(child)));
  }
  if (!isValidElement<{ children?: ReactNode; actions?: ReactNode }>(node)) {
    return node;
  }
  if (node.type === Slot) {
    return resolveSlots(await Slot(node.props as Parameters<typeof Slot>[0]));
  }
  const { children, actions } = node.props;
  const withActions =
    actions === undefined
      ? node
      : cloneElement(node, { actions: await resolveSlots(actions) });
  return children === undefined
    ? withActions
    : cloneElement(withActions, undefined, await resolveSlots(children));
}

async function openPage(search: Record<string, string> = {}) {
  const page = await AuditLogPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve(search),
  });
  const tree = await resolveSlots(page);
  return render(<>{tree}</>);
}

function signInAs(change: { orgRole?: string; userRole?: string } = {}) {
  mockRequireModuleAccess.mockResolvedValue({
    userId: "user-1",
    organizationId: "org-1",
    orgRole: "owner",
    memberRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "UTC",
    ...change,
  });
}

beforeEach(() => {
  contribute();
  signInAs();
});

describe("the buttons of the audit log", () => {
  it("are in the header of the page and know the list", async () => {
    const { container } = await openPage();

    expect(
      container.querySelector('header[data-slot="page-header"]'),
    ).toContainElement(
      screen.getByRole("button", { name: "Report of audit-logs.entries" }),
    );
  });

  it.each([[{}], [{ tab: "organization" }]])(
    "are there for a global admin at %j, the tab of the organization",
    async (search) => {
      signInAs({ userRole: "admin" });

      await openPage(search);

      expect(
        screen.getByRole("region", { name: "entries of the organization" }),
      ).toBeInTheDocument();
      expect(screen.getAllByRole("button")).toHaveLength(1);
    },
  );

  it.each(["admin", "superadmin"])(
    "are not on the tab of the accounts of a global %s",
    async (userRole) => {
      signInAs({ userRole });

      await openPage({ tab: "accounts" });

      expect(
        screen.getByRole("region", { name: "entries of the accounts" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button")).toBeNull();
    },
  );

  it("are there for an owner whose address asks for the accounts but who sees the organization", async () => {
    await openPage({ tab: "accounts" });

    expect(
      screen.getByRole("region", { name: "entries of the organization" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("are chosen by the role of the person", async () => {
    contribute(["owner"]);
    signInAs({ orgRole: "admin" });

    await openPage();

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("are missing without an error when no module adds one", async () => {
    moduleSlots.length = 0;

    await openPage();

    expect(
      screen.getByRole("region", { name: "entries of the organization" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "title",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});
