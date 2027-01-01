import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const {
  mockRequireModuleAccess,
  mockListAuditLogs,
  mockFindActor,
  mockListAccountAuditLogs,
  SERVER_MESSAGES,
} = vi.hoisted(() => ({
  mockRequireModuleAccess: vi.fn(),
  mockListAuditLogs: vi.fn(),
  mockFindActor: vi.fn(),
  mockListAccountAuditLogs: vi.fn(),
  SERVER_MESSAGES: {
    "audit-logs.title": "Dziennik zdarzeń",
    "audit-logs.description": "Historia zmian w organizacji.",
  } as Record<string, string>,
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getLocale: vi.fn(async () => "pl"),
  getTranslations: vi.fn(
    async (scope?: string | { namespace?: string }) => (key: string) => {
      const namespace = typeof scope === "string" ? scope : scope?.namespace;
      const value = SERVER_MESSAGES[`${namespace ?? ""}.${key}`];
      return value ?? `${namespace ?? ""}.${key}`;
    },
  ),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: mockRequireModuleAccess,
}));
vi.mock("@/features/audit-logs/services/queries/audit-log-queries", () => ({
  listAuditLogsQuery: mockListAuditLogs,
}));
vi.mock(
  "@/features/audit-logs/services/queries/audit-log-actor-queries",
  () => ({ findAuditLogActorQuery: mockFindActor }),
);
vi.mock(
  "@/features/audit-logs/services/queries/account-audit-log-queries",
  () => ({ listAccountAuditLogsQuery: mockListAccountAuditLogs }),
);
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn(), Link: "a" }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/shared/lib/auth/request-auth", () => ({
  rememberRequestOrganization: vi.fn(),
  readAuthoritativeSession: vi.fn(async () => ({
    user: { id: "user-1", role: "user" },
    session: { id: "session-1", activeOrganizationId: "org-1" },
  })),
}));
vi.mock("@/features/audit-logs/components/audit-log-view", () => ({
  AuditLogView: ({
    selectedActor,
  }: {
    selectedActor: { value: string; label: string } | null;
  }) => (
    <section aria-label="audit log view">
      {selectedActor === null
        ? "no user chosen"
        : `${selectedActor.value} ${selectedActor.label}`}
    </section>
  ),
}));
vi.mock("@/features/audit-logs/components/audit-log-tabs", () => ({
  AuditLogTabs: () => <nav aria-label="audit log tabs" />,
}));
vi.mock("@/features/audit-logs/components/account-audit-log-view", () => ({
  AccountAuditLogView: () => <section aria-label="account audit log view" />,
}));

import AuditLogPage from "../page";

async function renderPage(search: Record<string, string> = {}) {
  return render(
    await AuditLogPage({
      params: Promise.resolve({ locale: "pl" }),
      searchParams: Promise.resolve(search),
    }),
  );
}

describe("/audit-log", () => {
  beforeEach(() => {
    mockRequireModuleAccess.mockResolvedValue({
      userId: "user-1",
      organizationId: "org-1",
      orgRole: "owner",
      userRole: "user",
      serviceMode: false,
    });
    mockListAuditLogs.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      pageSize: 25,
    });
    mockFindActor.mockResolvedValue(null);
    mockListAccountAuditLogs.mockResolvedValue({ items: [] });
  });

  it("strona jest chroniona dostępem do modułu audit-logs", async () => {
    await renderPage();
    expect(mockRequireModuleAccess).toHaveBeenCalledWith("audit-logs");
  });

  it("ma jeden nagłówek h1 Dziennik zdarzeń we wspólnym nagłówku strony", async () => {
    const { container } = await renderPage();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("Dziennik zdarzeń");
    expect(
      container.querySelector('header[data-slot="page-header"]'),
    ).toContainElement(headings[0]);
  });

  it("pokazuje opis strony w nagłówku strony", async () => {
    const { container } = await renderPage();
    expect(
      container.querySelector('header[data-slot="page-header"]'),
    ).toContainElement(screen.getByText("Historia zmian w organizacji."));
  });

  it("widok dziennika jest pod nagłówkiem strony, poza nim", async () => {
    const { container } = await renderPage();
    const header = container.querySelector('header[data-slot="page-header"]');
    const view = screen.getByRole("region", { name: "audit log view" });
    expect(header).not.toContainElement(view);
    expect(
      screen.getByRole("heading", { level: 1 }).compareDocumentPosition(view) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("gives the user filter the name of the user in the address", async () => {
    mockFindActor.mockImplementation(async (userId?: string) =>
      userId === "01a27925-0900-7000-8000-000000000002"
        ? {
            value: "01a27925-0900-7000-8000-000000000002",
            label: "Alan Turing",
          }
        : null,
    );

    await renderPage({ userId: "01a27925-0900-7000-8000-000000000002" });

    expect(
      screen.getByRole("region", { name: "audit log view" }),
    ).toHaveTextContent("01a27925-0900-7000-8000-000000000002 Alan Turing");
  });

  it("looks for no user when the address has a text that is not an id", async () => {
    await renderPage({ userId: "alan" });

    expect(mockFindActor.mock.calls).toEqual([[undefined]]);
    expect(
      screen.getByRole("region", { name: "audit log view" }),
    ).toHaveTextContent("no user chosen");
  });

  it("the accounts tab reads neither the organization's entries nor the name of a user", async () => {
    mockRequireModuleAccess.mockResolvedValue({
      userId: "user-1",
      organizationId: "org-1",
      orgRole: "owner",
      userRole: "admin",
      serviceMode: false,
      timezone: "UTC",
    });

    await renderPage({
      tab: "accounts",
      userId: "01a27925-0900-7000-8000-000000000002",
    });

    expect(
      screen.getByRole("region", { name: "account audit log view" }),
    ).toBeInTheDocument();
    expect(mockFindActor).not.toHaveBeenCalled();
    expect(mockListAuditLogs).not.toHaveBeenCalled();
  });
});
