import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import coreMessages from "@/app/messages/en.json";
import auditLogsEn from "../../i18n/en.json";
import type { PaginatedResult } from "@/shared/types/common";
import type {
  AuditLogFilters,
  AuditLogRow,
} from "../../contracts/audit-log.types";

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
      auditActions: [],
    },
  ],
}));

import { AuditLogView } from "../audit-log-view";

const messages = { ...coreMessages, "audit-logs": auditLogsEn };

const FILTERS: AuditLogFilters = {
  page: 1,
  pageSize: 25,
  sortBy: "createdAt",
  sortDir: "desc",
};

function makeRow(overrides: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    id: "row-1",
    createdAt: new Date("2026-10-29T10:00:00Z"),
    action: "member.invited",
    entityType: "member",
    entityId: "m1",
    actor: { id: "u1", name: "Jan Kowalski", email: "jan@firma.pl" },
    oldData: null,
    newData: null,
    channel: "WEB",
    serviceMode: false,
    ...overrides,
  };
}

function renderView(rows: AuditLogRow[]) {
  const result: PaginatedResult<AuditLogRow> = {
    items: rows,
    totalItems: rows.length,
    totalPages: 1,
    currentPage: 1,
    pageSize: 25,
  };
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <AuditLogView
        result={result}
        filters={FILTERS}
        actors={[{ id: "u1", name: "Jan Kowalski" }]}
      />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AuditLogView system channel", () => {
  it("marks an entry from the SYSTEM channel even when it has an actor", () => {
    renderView([makeRow({ channel: "SYSTEM" })]);

    expect(screen.getByText("System")).toBeInTheDocument();
  });

  it("does not mark a WEB entry that has an actor as System", () => {
    renderView([makeRow({ channel: "WEB" })]);

    expect(screen.queryByText("System")).toBeNull();
  });

  it("does not mark an API entry as System", () => {
    renderView([makeRow({ channel: "API" })]);

    expect(screen.queryByText("System")).toBeNull();
    expect(screen.getByText("API")).toBeInTheDocument();
  });

  it("does not show the API badge for a SYSTEM entry", () => {
    renderView([makeRow({ channel: "SYSTEM" })]);

    expect(screen.queryByText("API")).toBeNull();
  });
});
