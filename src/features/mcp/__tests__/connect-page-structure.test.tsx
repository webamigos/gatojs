import type { ReactNode } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import { MESSAGES, type TestLocale } from "./server-intl-fixture";

const { state, config } = vi.hoisted(() => ({
  state: { locale: "en" as "en" | "pl", consent: {}, picker: {} },
  config: {} as { app?: { homePath: string } },
}));

vi.mock("@/gato.config", () => ({ default: config }));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/modules.generated", () => ({ moduleSlots: [] }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("./server-intl-fixture");
  return serverIntl(state);
});
vi.mock("@/shared/lib/auth/client", () => ({ authClient: { oauth2: {} } }));
vi.mock("@/features/mcp/services/commands/choose-organization-command", () => ({
  chooseOrganizationCommand: vi.fn(),
}));
vi.mock("@/features/mcp/services/queries/connect-page-queries", () => ({
  getConsentQuery: async () => state.consent,
  getOrganizationPickerQuery: async () => state.picker,
}));

type PageName = "consent" | "organization" | "error";

interface PageModule {
  default: (props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string>>;
  }) => Promise<ReactNode>;
  generateMetadata?: (props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<Record<string, string>>;
  }) => Promise<{ title?: unknown }>;
}

const CONSENT = {
  refusal: null,
  data: {
    clientName: "Claude",
    redirectHost: "claude.ai",
    desktopApp: null,
    runsOnThisComputer: false,
    organization: { id: "org-a", name: "Alfa" },
    email: "anna@example.com",
  },
};
const PICKER = {
  refusal: null,
  data: {
    clientName: "Claude",
    organizations: [
      { id: "org-a", name: "Alfa", mayConnect: true },
      { id: "org-b", name: "Beta", mayConnect: false },
    ],
  },
};
const CONNECT = {
  en: "Connect an AI app",
  pl: "Połącz aplikację AI",
};
const CHOOSE = {
  en: "Choose an organization",
  pl: "Wybierz organizację",
};
const GO_TO_THE_APP = {
  en: "Go to the app",
  pl: "Przejdź do aplikacji",
};
const NOTICES = [
  ["consent", "not-allowed"],
  ["consent", "impersonating"],
  ["consent", "expired"],
  ["organization", "no-organization"],
  ["organization", "impersonating"],
  ["organization", "expired"],
] as const;

async function pageModule(name: PageName): Promise<PageModule> {
  switch (name) {
    case "consent":
      return import("@/app/[locale]/(auth)/oauth/consent/page");
    case "organization":
      return import("@/app/[locale]/(auth)/oauth/organization/page");
    case "error":
      return import("@/app/[locale]/(auth)/oauth/error/page");
  }
}

function propsFor(locale: TestLocale) {
  return {
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve({ client_id: "client-1", sig: "abc" }),
  };
}

async function openInLayout(name: PageName, locale: TestLocale): Promise<void> {
  state.locale = locale;
  const { default: Page } = await pageModule(name);
  const { default: AuthLayout } = await import("@/app/[locale]/(auth)/layout");
  render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      {await AuthLayout({
        params: Promise.resolve({ locale }),
        children: await Page(propsFor(locale)),
      })}
    </TestIntlProvider>,
  );
}

function expectOneMainWithTheHeading(text: string): void {
  const main = screen.getAllByRole("main");
  expect(main).toHaveLength(1);
  const headings = screen.getAllByRole("heading", { level: 1 });
  expect(headings.map(({ textContent }) => textContent)).toEqual([text]);
  expect(main[0]).toContainElement(headings[0] ?? null);
}

beforeEach(() => {
  delete config.app;
  state.consent = CONSENT;
  state.picker = PICKER;
});

describe("a connect page inside the auth layout", () => {
  it.each([
    ["consent", "en", CONNECT.en],
    ["consent", "pl", CONNECT.pl],
    ["organization", "en", CHOOSE.en],
    ["organization", "pl", CHOOSE.pl],
    ["error", "en", CONNECT.en],
    ["error", "pl", CONNECT.pl],
  ] as const)(
    "%s has in %s one main with one first-level heading",
    async (name, locale, heading) => {
      await openInLayout(name, locale);

      expectOneMainWithTheHeading(heading);
    },
  );

  it.each(NOTICES)(
    "%s has one main with one first-level heading in the notice %s",
    async (name, refusal) => {
      state.consent = { refusal };
      state.picker = { refusal };

      await openInLayout(name, "en");

      expectOneMainWithTheHeading("Connect an AI app");
      expect(
        within(screen.getByRole("main")).getByRole("alert"),
      ).toHaveTextContent(/\S/);
    },
  );

  it.each([
    ["consent", "en", CONNECT.en],
    ["consent", "pl", CONNECT.pl],
    ["organization", "en", CHOOSE.en],
    ["organization", "pl", CHOOSE.pl],
    ["error", "en", CONNECT.en],
    ["error", "pl", CONNECT.pl],
  ] as const)("%s has a page title in %s", async (name, locale, title) => {
    state.locale = locale;
    const { generateMetadata } = await pageModule(name);

    expect(generateMetadata).toBeTypeOf("function");
    expect(await generateMetadata?.(propsFor(locale))).toMatchObject({ title });
  });
});

describe("the picker when no organization can be chosen", () => {
  const CLOSED = [
    { id: "org-a", name: "Alfa", mayConnect: false },
    { id: "org-b", name: "Beta", mayConnect: false },
  ];

  it.each([
    ["en", "/en/dashboard"],
    ["pl", "/dashboard"],
  ] as const)("has in %s a link to the app", async (locale, address) => {
    state.picker = {
      refusal: null,
      data: { clientName: "Claude", organizations: CLOSED },
    };

    await openInLayout("organization", locale);

    expect(
      screen.getByRole("link", { name: GO_TO_THE_APP[locale] }),
    ).toHaveAttribute("href", address);
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
});

describe("the notice of a connect page", () => {
  it.each(NOTICES)(
    "on %s for %s has a link to the app in both languages",
    async (name, refusal) => {
      state.consent = { refusal };
      state.picker = { refusal };

      await openInLayout(name, "en");
      expect(
        screen.getByRole("link", { name: GO_TO_THE_APP.en }),
      ).toHaveAttribute("href", "/en/dashboard");
      cleanup();
      await openInLayout(name, "pl");
      expect(
        screen.getByRole("link", { name: GO_TO_THE_APP.pl }),
      ).toHaveAttribute("href", "/dashboard");
    },
  );

  it("shows the border of an outline button, which a transparent one would hide", async () => {
    state.consent = { refusal: "not-allowed" };

    await openInLayout("consent", "en");

    const link = screen.getByRole("link", { name: GO_TO_THE_APP.en });
    expect(link).toHaveClass("border-input");
    expect(link).not.toHaveClass("border-transparent");
  });

  it("leads to the home path of the project", async () => {
    config.app = { homePath: "/start" };
    state.consent = { refusal: "not-allowed" };

    await openInLayout("consent", "en");

    expect(
      screen.getByRole("link", { name: GO_TO_THE_APP.en }),
    ).toHaveAttribute("href", "/en/start");
  });

  it.each(["consent", "organization"] as const)(
    "is the only place with that link: %s has none",
    async (name) => {
      await openInLayout(name, "en");

      expect(
        screen.queryByRole("link", { name: GO_TO_THE_APP.en }),
      ).not.toBeInTheDocument();
    },
  );
});
