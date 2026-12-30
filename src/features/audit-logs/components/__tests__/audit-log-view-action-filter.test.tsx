import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import auditLogsEn from "../../i18n/en.json";
import auditLogsPl from "../../i18n/pl.json";

const { stableRouter, currentSearch } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "" },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(currentSearch.value),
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

function viewTree(locale: "en" | "pl", action?: string) {
  return (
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
        selectedActor={null}
      />
    </TestIntlProvider>
  );
}

function renderView(locale: "en" | "pl", action?: string) {
  render(viewTree(locale, action));
}

const ACTION_LABEL = { en: "Action", pl: "Akcja" } as const;

async function openActionFilter(locale: "en" | "pl"): Promise<string[]> {
  const user = userEvent.setup();
  renderView(locale);
  await user.click(
    screen.getByRole("combobox", { name: ACTION_LABEL[locale] }),
  );
  const options = await screen.findAllByRole("option");
  return options.map((option) => option.textContent ?? "");
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  currentSearch.value = "";
});

describe("action filter of the organization tab", () => {
  it.each([
    ["en", "Action", "All", "Member invited"],
    ["pl", "Akcja", "Wszystkie", "Zaproszenie członka"],
  ] as const)(
    "is named in %s: %s, with and without a chosen action",
    (locale, name, all, chosen) => {
      renderView(locale);
      expect(screen.getByRole("combobox", { name })).toHaveValue("");
      expect(screen.getByRole("combobox", { name })).toHaveAttribute(
        "placeholder",
        all,
      );
      cleanup();

      renderView(locale, "member.invited");
      expect(screen.getByRole("combobox", { name })).toHaveValue(chosen);
    },
  );

  it.each([
    [
      "an action of the accounts tab",
      "user.role_changed",
      "Global role changed",
    ],
    ["an unknown action", "foo.bar", "foo.bar"],
  ])("shows %s from the address: %s", (_label, action, shown) => {
    renderView("en", action);

    expect(screen.getByRole("combobox", { name: "Action" })).toHaveValue(shown);
  });

  it("offers only the actions an organization row can have, in English", async () => {
    const options = await openActionFilter("en");

    expect(options.toSorted()).toEqual([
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

  it("keeps the letters typed after clearing while the address changes later", async () => {
    const user = userEvent.setup();
    currentSearch.value = "action=member.invited";
    const { rerender } = render(viewTree("en", "member.invited"));
    const field = screen.getByRole("combobox", { name: "Action" });
    expect(field).toHaveValue("Member invited");

    await user.clear(field);
    expect(stableRouter.push.mock.calls).toEqual([["/audit-log"]]);
    expect(field).toHaveValue("");
    await user.keyboard("member ro");
    expect(field).toHaveValue("member ro");

    currentSearch.value = "";
    rerender(viewTree("en"));

    expect(field).toHaveValue("member ro");
    await waitFor(() =>
      expect(
        screen.getAllByRole("option").map((option) => option.textContent),
      ).toEqual(["Member role changed"]),
    );
    await user.keyboard("{Enter}");

    expect(field).toHaveValue("Member role changed");
    expect(stableRouter.push.mock.calls).toEqual([
      ["/audit-log"],
      ["/audit-log?action=member.role_changed"],
    ]);
  });
});
