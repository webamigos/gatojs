import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { createTranslator } from "next-intl";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/pl.json";
import auditLogsPl from "../../i18n/pl.json";
import type { AuditLogRow } from "../../contracts/audit-log.types";

const messages = { ...coreMessages, "audit-logs": auditLogsPl };

const { queryMock, mockGetOrgContext } = vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
  return { queryMock: vi.fn(), mockGetOrgContext: vi.fn() };
});

vi.mock("next-intl/server", () => ({
  getTranslations: vi.fn(async (namespace: string) =>
    createTranslator({
      locale: "pl",
      messages,
      namespace,
    } as Parameters<typeof createTranslator>[0]),
  ),
  getLocale: vi.fn(async () => "pl"),
}));
vi.mock("@/modules.generated", () => ({
  modules: [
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
vi.mock("../../services/queries/audit-trail-query", () => ({
  getEntityAuditTrailQuery: queryMock,
}));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: () => mockGetOrgContext(),
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

import { AuditTrail } from "../audit-trail";

function row(): AuditLogRow {
  return {
    id: "row-1",
    createdAt: new Date("2026-03-29T01:30:00Z"),
    action: "member.invited",
    entityType: "delivery",
    entityId: "123",
    actor: { id: "u1", name: "Jan Kowalski", email: "jan@firma.pl" },
    oldData: null,
    newData: null,
    channel: "WEB",
    serviceMode: false,
  };
}

async function renderTrailIn(timezone: string) {
  mockGetOrgContext.mockResolvedValue({
    userId: "u1",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "user",
    serviceMode: false,
    timezone,
  });
  const element = await AuditTrail({ entityType: "delivery", entityId: "123" });
  return render(
    <TestIntlProvider locale="pl" messages={messages}>
      {element}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  queryMock.mockReset();
  queryMock.mockResolvedValue([row()]);
});

describe("AuditTrail dates in organization time", () => {
  it("renders 2026-03-29T01:30:00Z as 29.03.2026, 03:30 for Europe/Warsaw", async () => {
    const { container } = await renderTrailIn("Europe/Warsaw");

    expect(container.querySelector("time")).toHaveTextContent(
      "29.03.2026, 03:30",
    );
  });

  it("renders 2026-03-29T01:30:00Z as 28.03.2026, 21:30 (previous day) for America/New_York", async () => {
    const { container } = await renderTrailIn("America/New_York");

    expect(container.querySelector("time")).toHaveTextContent(
      "28.03.2026, 21:30",
    );
  });

  it("keeps the dateTime attribute as the UTC instant", async () => {
    const { container } = await renderTrailIn("America/New_York");

    expect(container.querySelector("time")).toHaveAttribute(
      "datetime",
      "2026-03-29T01:30:00.000Z",
    );
  });
});
