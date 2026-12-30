import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/pl.json";
import auditLogsPl from "../../i18n/pl.json";
import type { PaginatedResult } from "@/shared/types/common";
import type {
  AuditLogFilters,
  AuditLogRow,
} from "../../contracts/audit-log.types";

const { stableRouter } = vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
  return {
    stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  };
});

vi.mock("@/i18n/routing", () => ({
  useRouter: () => stableRouter,
  usePathname: () => "/audit-log",
}));
vi.mock("next/navigation", () => ({
  useRouter: () => stableRouter,
  usePathname: () => "/audit-log",
  useSearchParams: () => new URLSearchParams(""),
}));
vi.mock("@/modules.client.generated", () => ({
  clientModules: [
    {
      key: "audit-logs",
      nav: [],
      routePrefixes: [],
      auditActions: [
        { action: "member.invited", labelKey: "action-member-invited" },
      ],
    },
  ],
}));

import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { AuditLogView } from "../audit-log-view";

const messages = { ...coreMessages, "audit-logs": auditLogsPl };

const FILTERS: AuditLogFilters = {
  page: 1,
  pageSize: 25,
  sortBy: "createdAt",
  sortDir: "desc",
};

function makeRow(createdAt: string): AuditLogRow {
  return {
    id: "row-1",
    createdAt: new Date(createdAt),
    action: "member.invited",
    entityType: "member",
    entityId: "m1",
    actor: { id: "u1", name: "Jan Kowalski", email: "jan@firma.pl" },
    oldData: null,
    newData: null,
    channel: "WEB",
    serviceMode: false,
    impersonatedBy: null,
  };
}

function renderIn(timezone: string, createdAt = "2026-03-29T01:30:00Z") {
  const result: PaginatedResult<AuditLogRow> = {
    items: [makeRow(createdAt)],
    totalItems: 1,
    totalPages: 1,
    currentPage: 1,
    pageSize: 25,
  };
  return render(
    <TestIntlProvider locale="pl" messages={messages}>
      <TimezoneProvider timezone={timezone}>
        <AuditLogView result={result} filters={FILTERS} selectedActor={null} />
      </TimezoneProvider>
    </TestIntlProvider>,
  );
}

function createdCell(container: HTMLElement): HTMLElement {
  const cell = container.querySelector<HTMLElement>("time");
  if (!cell) {
    throw new Error("Brak komórki daty");
  }
  return cell;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AuditLogView dates in organization time", () => {
  it("renders 2026-03-29T01:30:00Z as 29.03.2026, 03:30:00 for Europe/Warsaw", () => {
    const { container } = renderIn("Europe/Warsaw");

    expect(createdCell(container)).toHaveTextContent("29.03.2026, 03:30:00");
  });

  it("renders 2026-03-29T01:30:00Z as 28.03.2026, 21:30:00 (previous day) for America/New_York", () => {
    const { container } = renderIn("America/New_York");

    expect(createdCell(container)).toHaveTextContent("28.03.2026, 21:30:00");
  });

  it("keeps the machine-readable dateTime attribute as the UTC instant", () => {
    const { container } = renderIn("America/New_York");

    expect(createdCell(container)).toHaveAttribute(
      "datetime",
      "2026-03-29T01:30:00.000Z",
    );
  });

  it("renders UTC for an organization on UTC", () => {
    const { container } = renderIn("UTC");

    expect(createdCell(container)).toHaveTextContent("29.03.2026, 01:30:00");
  });

  it("does not render the server zone (Asia/Tokyo) time", () => {
    renderIn("Europe/Warsaw");

    expect(screen.queryByText(/10:30/)).toBeNull();
  });
});
