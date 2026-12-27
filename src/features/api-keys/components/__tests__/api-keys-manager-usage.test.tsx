import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import coreMessagesEn from "@/app/messages/en.json";
import coreMessagesPl from "@/app/messages/pl.json";
import usersEn from "@/features/users/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";
import { TestIntlProvider } from "@/test/intl";
import type { ApiKeyRow } from "../../contracts/api-key.types";
import apiKeysEn from "../../i18n/en.json";
import apiKeysPl from "../../i18n/pl.json";

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("../../services/commands/api-key-commands", () => ({
  createApiKeyCommand: vi.fn(),
  revokeApiKeyCommand: vi.fn(),
  deleteApiKeyCommand: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { ApiKeysManager } from "../api-keys-manager";

const BUSY_KEY = "0190a000-0000-7000-8000-0000000000c1";
const QUIET_KEY = "0190a000-0000-7000-8000-0000000000c2";

const MESSAGES = {
  en: { ...coreMessagesEn, users: usersEn, "api-keys": apiKeysEn },
  pl: { ...coreMessagesPl, users: usersPl, "api-keys": apiKeysPl },
};

function key(overrides: Partial<ApiKeyRow>): ApiKeyRow {
  return {
    id: BUSY_KEY,
    name: "CRM",
    displayPrefix: "gato_live_ab12",
    scopes: ["organization:read"],
    lastUsedAt: null,
    expiresAt: null,
    revokedAt: null,
    createdAt: new Date("2027-01-01T00:00:00.000Z"),
    createdBy: { id: "u1", name: "Jan Kowalski" },
    ...overrides,
  };
}

const USAGE = { [BUSY_KEY]: { calls: 42, limited: true } };

interface Shown {
  keys?: ApiKeyRow[];
  usage?: Record<string, { calls: number; limited: boolean }> | null;
  impersonating?: boolean;
  locale?: "en" | "pl";
  timezone?: string;
}

function list({
  keys = [key({}), key({ id: QUIET_KEY, name: "Warehouse" })],
  usage = USAGE,
  impersonating = false,
  locale = "en",
  timezone = "UTC",
}: Shown = {}) {
  return (
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <TimezoneProvider timezone={timezone}>
        <ServiceModeProvider
          active={false}
          organizationId="org-7"
          organizationName="Acme"
        >
          <ApiKeysManager
            keys={keys}
            usage={usage}
            impersonating={impersonating}
          />
        </ServiceModeProvider>
      </TimezoneProvider>
    </TestIntlProvider>
  );
}

function renderKeys(shown?: Shown) {
  return render(list(shown));
}

function rowOf(name: string) {
  return within(screen.getByRole("row", { name: new RegExp(name) }));
}

function shownNames(): (string | null)[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0].textContent);
}

describe("the calls in the list of keys", () => {
  it("are shown with a badge for a key that met its limit", () => {
    renderKeys();

    expect(
      screen.getByRole("columnheader", { name: "Calls (24 h)" }),
    ).toBeVisible();
    expect(rowOf("CRM").getByText("42")).toBeVisible();
    expect(rowOf("CRM").getByText("Limited")).toBeVisible();
  });

  it("are 0 without a badge for a key without calls", () => {
    renderKeys();

    expect(rowOf("Warehouse").getByText("0")).toBeVisible();
    expect(rowOf("Warehouse").queryByText("Limited")).not.toBeInTheDocument();
  });

  it("have no badge for a key below its limit", () => {
    renderKeys({ usage: { [BUSY_KEY]: { calls: 7, limited: false } } });

    expect(rowOf("CRM").getByText("7")).toBeVisible();
    expect(screen.queryByText("Limited")).not.toBeInTheDocument();
  });

  it("are written in Polish", () => {
    renderKeys({ locale: "pl" });

    expect(
      screen.getByRole("columnheader", { name: "Wywołania (24 h)" }),
    ).toBeVisible();
    expect(rowOf("CRM").getByText("Ograniczony")).toBeVisible();
  });
});

describe("the calls in the list of keys when they are not known", () => {
  const callsColumn = () => {
    const headers = screen
      .getAllByRole("columnheader")
      .map((header) => header.textContent);
    return headers.indexOf("Calls (24 h)");
  };
  const callsCells = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map(
        (row) => within(row).getAllByRole("cell")[callsColumn()].textContent,
      );

  it("are a dash for every key, without a badge", () => {
    renderKeys({ usage: null });

    expect(callsCells()).toEqual(["-", "-"]);
    expect(screen.queryByText("Limited")).not.toBeInTheDocument();
  });

  it("do not change the order of the keys when sorted", async () => {
    const user = userEvent.setup();
    renderKeys({
      usage: null,
      keys: [
        key({ id: "key-1", name: "Warehouse" }),
        key({ id: "key-2", name: "Accounting" }),
        key({ id: "key-3", name: "Shop" }),
      ],
    });

    for (const direction of ["first", "second", "third"]) {
      await user.click(screen.getByRole("button", { name: "Calls (24 h)" }));

      expect(shownNames(), `${direction} click`).toEqual([
        "Warehouse",
        "Accounting",
        "Shop",
      ]);
      expect(callsCells(), `${direction} click`).toEqual(["-", "-", "-"]);
    }
  });
});

describe("the mounted list of keys", () => {
  const used = [key({ lastUsedAt: new Date("2027-01-15T23:30:00.000Z") })];

  it("shows new counts after a refresh", () => {
    const { rerender } = renderKeys();

    rerender(list({ usage: { [BUSY_KEY]: { calls: 43, limited: false } } }));

    expect(rowOf("CRM").getByText("43")).toBeVisible();
    expect(rowOf("CRM").queryByText("Limited")).not.toBeInTheDocument();
  });

  it("changes its headers, labels and dates with the language", () => {
    const { rerender } = renderKeys({ keys: used });
    expect(rowOf("CRM").getByText("1/15/27, 11:30 PM")).toBeVisible();

    rerender(list({ keys: used, locale: "pl" }));

    expect(screen.getByRole("columnheader", { name: "Nazwa" })).toBeVisible();
    expect(rowOf("CRM").getByText("Aktywny")).toBeVisible();
    expect(rowOf("CRM").getByText("15.01.2027, 23:30")).toBeVisible();
  });

  it("changes its dates with the timezone of the organization", () => {
    const { rerender } = renderKeys({ keys: used });

    rerender(list({ keys: used, timezone: "Europe/Warsaw" }));

    expect(rowOf("CRM").getByText("1/16/27, 12:30 AM")).toBeVisible();
  });
});

describe("the list of keys sorted by calls", () => {
  it("compares numbers, with 0 for a key without calls", async () => {
    const user = userEvent.setup();
    renderKeys({
      keys: [
        key({ id: "key-1", name: "Warehouse" }),
        key({ id: "key-2", name: "Accounting" }),
        key({ id: "key-3", name: "Shop" }),
        key({ id: "key-4", name: "Archive" }),
      ],
      usage: {
        "key-1": { calls: 42, limited: false },
        "key-2": { calls: 1000, limited: false },
        "key-3": { calls: 9, limited: false },
      },
    });

    await user.click(screen.getByRole("button", { name: "Calls (24 h)" }));

    expect(
      screen.getByRole("columnheader", { name: "Calls (24 h)" }),
    ).toHaveAttribute("aria-sort", "descending");
    expect(shownNames()).toEqual([
      "Accounting",
      "Warehouse",
      "Shop",
      "Archive",
    ]);
  });
});

describe("the Activity link of a key", () => {
  async function openMenu(name: string) {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name }));
    await screen.findByRole("menu");
  }

  it.each([
    ["en", "Key actions: CRM integration", "Activity"],
    ["pl", "Akcje klucza: CRM integration", "Aktywność"],
  ] as const)(
    "is in the menu that is named with the key in %s",
    async (locale, menu, text) => {
      renderKeys({ keys: [key({ name: "CRM integration" })], locale });

      await openMenu(menu);

      const link = screen.getByRole("menuitem", { name: text });
      expect(link.textContent).toBe(text);
    },
  );

  it.each([
    ["CRM", "/api-keys/0190a000-0000-7000-8000-0000000000c1"],
    ["Warehouse", "/api-keys/0190a000-0000-7000-8000-0000000000c2"],
  ])("opens the page of its own key %s", async (name, href) => {
    renderKeys();

    await openMenu(`Key actions: ${name}`);

    expect(screen.getByRole("menuitem", { name: "Activity" })).toHaveAttribute(
      "href",
      href,
    );
  });

  it.each([
    ["revoked", { revokedAt: new Date("2027-01-02T00:00:00.000Z") }],
    ["expired", { expiresAt: new Date("2020-01-02T00:00:00.000Z") }],
  ])("is there for a key that is %s", async (_name, state) => {
    renderKeys({ keys: [key(state)] });

    await openMenu("Key actions: CRM");

    expect(screen.getByRole("menuitem", { name: "Activity" })).toBeVisible();
  });

  it("works while Revoke does not, during impersonation", async () => {
    renderKeys({ keys: [key({})], impersonating: true });

    await openMenu("Key actions: CRM");

    expect(screen.getByRole("menuitem", { name: "Revoke" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    const link = screen.getByRole("menuitem", { name: "Activity" });
    expect(link).toHaveAttribute(
      "href",
      "/api-keys/0190a000-0000-7000-8000-0000000000c1",
    );
    expect(link).not.toHaveAttribute("aria-disabled", "true");
  });
});
