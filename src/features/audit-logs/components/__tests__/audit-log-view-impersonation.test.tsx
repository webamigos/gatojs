import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import auditLogsEn from "../../i18n/en.json";
import auditLogsPl from "../../i18n/pl.json";
import type { AuditLogRow } from "../../contracts/audit-log.types";

const { stableRouter } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => stableRouter,
  usePathname: () => "/audit-log",
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => stableRouter,
  usePathname: () => "/audit-log",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/modules.client.generated", () => ({
  clientModules: [
    {
      key: "audit-logs",
      nav: [],
      routePrefixes: [],
      auditActions: [
        {
          action: "impersonation.started",
          labelKey: "action-impersonation-started",
        },
        {
          action: "impersonation.stopped",
          labelKey: "action-impersonation-stopped",
        },
      ],
    },
  ],
}));

import { AuditLogView } from "../audit-log-view";

function makeRow(overrides: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    id: "row-1",
    createdAt: new Date("2026-12-13T10:00:00Z"),
    action: "member.invited",
    entityType: "member",
    entityId: "m1",
    actor: { id: "u-target", name: "Target Name", email: "t@a.example" },
    oldData: null,
    newData: null,
    channel: "WEB",
    serviceMode: false,
    impersonatedBy: { id: "u-super", name: "Super Name" },
    ...overrides,
  };
}

function renderView(locale: "pl" | "en", rows: AuditLogRow[]) {
  const messages =
    locale === "pl"
      ? { ...corePl, "audit-logs": auditLogsPl }
      : { ...coreEn, "audit-logs": auditLogsEn };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      <AuditLogView
        result={{
          items: rows,
          totalItems: rows.length,
          totalPages: 1,
          currentPage: 1,
          pageSize: 25,
        }}
        filters={{
          page: 1,
          pageSize: 25,
          sortBy: "createdAt",
          sortDir: "desc",
        }}
        selectedActor={null}
      />
    </TestIntlProvider>,
  );
}

describe("AuditLogView impersonation attribution", () => {
  it("renders 'as Target Name, by Super Name' in English", () => {
    renderView("en", [makeRow()]);

    expect(
      screen.getAllByText(/as Target Name, by Super Name/).length,
    ).toBeGreaterThan(0);
  });

  it("renders 'jako Target Name, przez Super Name' in Polish", () => {
    renderView("pl", [makeRow()]);

    expect(
      screen.getAllByText(/jako Target Name, przez Super Name/).length,
    ).toBeGreaterThan(0);
  });

  it("renders no attribution for a row without an impersonator", () => {
    renderView("en", [makeRow({ impersonatedBy: null })]);

    expect(screen.queryByText(/as Target Name, by/)).toBeNull();
    expect(screen.queryByText(/by Super Name/)).toBeNull();
  });

  it("labels the impersonation actions in English", () => {
    renderView("en", [
      makeRow({ action: "impersonation.started", impersonatedBy: null }),
      makeRow({
        id: "row-2",
        action: "impersonation.stopped",
        impersonatedBy: null,
      }),
    ]);

    expect(screen.getAllByText("Impersonation started").length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("Impersonation ended").length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText("impersonation.started")).toBeNull();
  });
});
