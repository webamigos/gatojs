import { describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  clientModules: [
    (await import("../../module")).default,
    {
      key: "warehouse",
      nav: [],
      routePrefixes: [],
      auditActions: [{ action: "delivery.received", labelKey: "received" }],
    },
  ],
}));

import { AuditLogView } from "../audit-log-view";

function renderView(locale: "en" | "pl", action?: string) {
  render(
    <TestIntlProvider
      locale={locale}
      messages={{
        ...(locale === "en" ? coreEn : corePl),
        "audit-logs": locale === "en" ? auditLogsEn : auditLogsPl,
        warehouse: { received: "Delivery received" },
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
          action,
        }}
        actors={[]}
      />
    </TestIntlProvider>,
  );
}

async function openActionFilter(locale: "en" | "pl"): Promise<string[]> {
  const user = userEvent.setup();
  renderView(locale);
  await user.click(screen.getByRole("combobox"));
  const options = await screen.findAllByRole("option");
  return options.map((option) => option.textContent ?? "");
}

describe("action filter of the organization tab", () => {
  it.each([
    ["en", "Action", "All", "Member invited"],
    ["pl", "Akcja", "Wszystkie", "Zaproszenie członka"],
  ] as const)(
    "is named in %s: %s, with and without a chosen action",
    (locale, name, all, chosen) => {
      renderView(locale);
      expect(screen.getByRole("combobox", { name })).toHaveTextContent(all);
      cleanup();

      renderView(locale, "member.invited");
      expect(screen.getByRole("combobox", { name })).toHaveTextContent(chosen);
    },
  );

  it("offers only the actions an organization row can have, in English", async () => {
    const options = await openActionFilter("en");

    expect(options.toSorted()).toEqual([
      "All",
      "Delivery received",
      "Entered organization",
      "Impersonation ended",
      "Impersonation started",
      "Invitation accepted",
      "Invitation canceled",
      "Invitation sent again",
      "Member invited",
      "Member removed",
      "Member role changed",
      "Old audit log entries deleted",
      "Organization timezone changed",
      "Password reset link sent",
      "Record archived",
      "Record restored",
      "Sessions revoked",
      "Two-factor authentication reset",
      "User removed",
      "User restored",
      "User suspended",
    ]);
  });

  it("does not offer the seven account-only actions in Polish", async () => {
    const options = await openActionFilter("pl");

    expect(options).toContain("Konto zawieszone");
    expect(options).not.toContain("Zmieniono rolę globalną");
    expect(options).not.toContain("Zaktualizowano profil");
    expect(options).not.toContain("Zmieniono hasło");
    expect(options).not.toContain("Włączono uwierzytelnianie dwuskładnikowe");
    expect(options).not.toContain("Wyłączono uwierzytelnianie dwuskładnikowe");
    expect(options).not.toContain("Utworzono nowe kody zapasowe");
    expect(options).not.toContain("Zalogowano kodem zapasowym");
  });
});
