import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import auditLogsEn from "../../i18n/en.json";
import auditLogsPl from "../../i18n/pl.json";
import type { AuditLogRow } from "../../contracts/audit-log.types";

const { stableRouter } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/modules.client.generated", () => ({
  clientModules: [
    { key: "audit-logs", nav: [], routePrefixes: [], auditActions: [] },
  ],
}));

import { AuditLogView } from "../audit-log-view";

const CID = "0190a000-0000-7000-8000-000000000001";

const MESSAGES = {
  en: { ...coreEn, "audit-logs": auditLogsEn },
  pl: { ...corePl, "audit-logs": auditLogsPl },
};

function makeRow(overrides: Partial<AuditLogRow> = {}): AuditLogRow {
  return {
    id: "row-1",
    createdAt: new Date("2026-12-24T10:00:00Z"),
    action: "warehouse.moved",
    entityType: "delivery",
    entityId: "d1",
    actor: { id: "u1", name: "Basia", email: "basia@a.example" },
    oldData: null,
    newData: null,
    channel: "MCP",
    serviceMode: false,
    impersonatedBy: null,
    correlationId: null,
    ...overrides,
  };
}

function renderView(row: AuditLogRow, locale: "en" | "pl" = "en") {
  render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <AuditLogView
        result={{
          items: [row],
          totalItems: 1,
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

function entryRow(): HTMLElement {
  return screen.getAllByRole("row")[1];
}

describe("AuditLogView: the channel of an entry", () => {
  it.each([
    ["MCP", "en", "warehouse.movedAI app"],
    ["MCP", "pl", "warehouse.movedAplikacja AI"],
    ["API", "en", "warehouse.movedAPI"],
    ["API", "pl", "warehouse.movedAPI"],
    ["SYSTEM", "en", "warehouse.movedSystem"],
    ["SYSTEM", "pl", "warehouse.movedSystem"],
    ["WEB", "en", "warehouse.moved"],
    ["WEB", "pl", "warehouse.moved"],
  ] as const)("%s in %s reads %s", (channel, locale, text) => {
    renderView(makeRow({ channel }), locale);

    expect(within(entryRow()).getAllByRole("cell")[1].textContent).toBe(text);
  });
});

describe("AuditLogView: the correlation id", () => {
  it.each([
    ["en", "Correlation ID"],
    ["pl", "Identyfikator korelacji"],
  ] as const)(
    "is in the details in %s, also of an entry without changed data",
    async (locale, label) => {
      renderView(makeRow({ correlationId: CID }), locale);
      expect(screen.queryByText(CID)).toBeNull();

      await userEvent.click(entryRow());

      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByText(CID)).toBeInTheDocument();
    },
  );

  it("is next to the changed data, not instead of it", async () => {
    renderView(
      makeRow({ correlationId: CID, newData: { timezone: "Europe/Warsaw" } }),
    );

    await userEvent.click(entryRow());

    expect(screen.getByText(CID)).toBeInTheDocument();
    expect(screen.getByText(/"timezone": "Europe\/Warsaw"/)).toBeVisible();
  });

  it("has no label in the details of an entry without one", async () => {
    renderView(makeRow({ channel: "WEB", newData: { role: "admin" } }));

    await userEvent.click(entryRow());

    expect(screen.getByText(/"role": "admin"/)).toBeVisible();
    expect(screen.queryByText("Correlation ID")).toBeNull();
  });

  it("missing together with the changed data leaves nothing to open", () => {
    renderView(makeRow({ channel: "WEB" }));

    expect(entryRow()).not.toHaveAttribute("aria-expanded");
  });
});

describe("AuditLogView: the details of a removal", () => {
  it("show the old data when there is no new data and no correlation id", async () => {
    renderView(
      makeRow({
        channel: "WEB",
        oldData: { role: "admin" },
        newData: null,
        correlationId: null,
      }),
    );

    await userEvent.click(entryRow());

    expect(screen.getByText("Before").nextElementSibling?.textContent).toBe(
      '{\n  "role": "admin"\n}',
    );
    expect(screen.getByText("After").nextElementSibling?.textContent).toBe("-");
  });
});
