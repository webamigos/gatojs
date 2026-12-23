import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import auditLogsEn from "../../i18n/en.json";
import auditLogsPl from "../../i18n/pl.json";

const { stableRouter } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/modules.client.generated", async () => ({
  clientModules: [(await import("../../module")).default],
}));

import { AuditLogView } from "../audit-log-view";

const actors = [
  { id: "user-1", name: "Ada Lovelace" },
  { id: "user-2", name: "Alan Turing" },
];

function renderView(locale: "en" | "pl", userId?: string) {
  render(
    <TestIntlProvider
      locale={locale}
      messages={{
        ...(locale === "en" ? coreEn : corePl),
        "audit-logs": locale === "en" ? auditLogsEn : auditLogsPl,
      }}
    >
      <AuditLogView
        result={{
          items: [],
          totalItems: 0,
          totalPages: 0,
          currentPage: 1,
          pageSize: 25,
        }}
        filters={{
          page: 1,
          pageSize: 25,
          sortBy: "createdAt",
          sortDir: "desc",
          userId,
        }}
        actors={actors}
      />
    </TestIntlProvider>,
  );
}

describe("user filter of the organization tab", () => {
  it.each([
    ["en", "Actor", "All", "Alan Turing"],
    ["pl", "Autor", "Wszystkie", "Alan Turing"],
  ] as const)(
    "is named by its label in %s: %s, with and without a chosen user",
    (locale, name, all, chosen) => {
      renderView(locale);
      expect(screen.getByRole("combobox", { name })).toHaveTextContent(all);
      cleanup();

      renderView(locale, "user-2");
      expect(screen.getByRole("combobox", { name })).toHaveTextContent(chosen);
    },
  );

  it("keeps the action filter named by its own label next to it", () => {
    renderView("en");

    expect(screen.getByRole("combobox", { name: "Action" })).not.toBe(
      screen.getByRole("combobox", { name: "Actor" }),
    );
  });
});
