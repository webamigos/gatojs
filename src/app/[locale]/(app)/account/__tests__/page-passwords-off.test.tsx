import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import accountEn from "@/features/account/i18n/en.json";
import accountPl from "@/features/account/i18n/pl.json";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";
import { TestIntlProvider } from "@/test/intl";

const { state } = vi.hoisted(() => ({
  state: {
    config: {} as Record<string, unknown>,
    messages: {} as Record<string, Record<string, unknown>>,
  },
}));

vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: async (scope?: string | { namespace?: string }) => {
    const namespace = typeof scope === "string" ? scope : scope?.namespace;
    return (key: string) =>
      state.messages[namespace ?? ""]?.[key] ?? `${namespace}.${key}`;
  },
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/gato.config", () => ({
  get default() {
    return state.config;
  },
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return state.config;
  },
}));
vi.mock("@/shared/lib/auth/require-module-access", () => ({
  requireModuleAccess: vi.fn(async () => ({
    userId: "user-1",
    organizationId: "org-1",
    orgRole: "member",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
  })),
}));
vi.mock("@/shared/lib/auth/helpers", () => ({
  requireUser: vi.fn(async () => ({
    id: "user-1",
    name: "Jan",
    email: "jan@example.com",
  })),
}));
vi.mock("@/shared/components/slot", () => ({
  Slot: ({ id }: { id: string }) => <section aria-label={id} />,
}));
vi.mock(
  "@/features/account/services/commands/update-account-name-command",
  () => ({ updateAccountNameCommand: vi.fn() }),
);
vi.mock("@/features/auth/services/commands/change-password-command", () => ({
  changePasswordCommand: vi.fn(),
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import AccountPage from "../page";

const MESSAGES = {
  en: { ...coreEn, account: accountEn, auth: authEn },
  pl: { ...corePl, account: accountPl, auth: authPl },
};

async function renderPage(locale: "en" | "pl" = "en") {
  state.messages = {
    account: MESSAGES[locale].account,
    auth: MESSAGES[locale].auth,
  };
  const page = await AccountPage({
    params: Promise.resolve({ locale }),
  });
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      {page}
    </TestIntlProvider>,
  );
}

describe("/account change password card", () => {
  beforeEach(() => {
    state.config = {};
  });

  it("is absent with passwords off while the rest of the page stays", async () => {
    state.config = {
      auth: { magicLink: true, password: { enabled: false } },
    };

    await renderPage();

    expect(screen.queryByText("Change password")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Current password")).not.toBeInTheDocument();
    expect(screen.getByText("jan@example.com")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "account.sections" }),
    ).toBeInTheDocument();
  });

  it.each([
    ["the default config", {}],
    ["magic link on", { auth: { magicLink: true } }],
    [
      "password.enabled true",
      { auth: { magicLink: true, password: { enabled: true } } },
    ],
  ])("is shown with %s", async (_label, config) => {
    state.config = config;

    await renderPage();

    expect(
      screen.getByRole("button", { name: "Change password" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toBeInTheDocument();
  });
});

describe("/account page description", () => {
  it.each([
    ["en", "Manage your details.", "Manage your details and password."],
    ["pl", "Zarządzaj swoimi danymi.", "Zarządzaj swoimi danymi i hasłem."],
  ] as const)(
    "does not mention the password with passwords off: %s",
    async (locale, shown, hidden) => {
      state.config = {
        auth: { magicLink: true, password: { enabled: false } },
      };

      await renderPage(locale);

      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
      expect(screen.getByText(shown)).toBeInTheDocument();
    },
  );

  it.each([
    ["en", "the default config", {}, "Manage your details and password."],
    ["pl", "the default config", {}, "Zarządzaj swoimi danymi i hasłem."],
    [
      "en",
      "magic link on",
      { auth: { magicLink: true } },
      "Manage your details and password.",
    ],
    [
      "pl",
      "magic link on",
      { auth: { magicLink: true } },
      "Zarządzaj swoimi danymi i hasłem.",
    ],
    [
      "en",
      "password.enabled true",
      { auth: { magicLink: true, password: { enabled: true } } },
      "Manage your details and password.",
    ],
  ] as const)(
    "stays unchanged with passwords on: %s, %s",
    async (locale, _label, config, shown) => {
      state.config = config;

      await renderPage(locale);

      expect(screen.getByText(shown)).toBeInTheDocument();
    },
  );

  it.each([
    [
      "en",
      accountEn,
      "Manage your details and password.",
      "Manage your details.",
    ],
    [
      "pl",
      accountPl,
      "Zarządzaj swoimi danymi i hasłem.",
      "Zarządzaj swoimi danymi.",
    ],
  ])(
    "has the exact message texts: %s",
    (_locale, catalog, passwordsOn, passwordsOff) => {
      expect(catalog).toMatchObject({
        description: passwordsOn,
        "description-passwords-off": passwordsOff,
      });
    },
  );
});
