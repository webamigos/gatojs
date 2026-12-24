import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { state, getOrgContext, listUserAccounts, readFactor } = vi.hoisted(
  () => ({
    state: {
      locale: "en" as "en" | "pl",
      config: {} as Record<string, unknown>,
      messages: {} as Record<string, Record<string, string>>,
    },
    getOrgContext: vi.fn(),
    listUserAccounts: vi.fn(),
    readFactor: vi.fn(),
  }),
);

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: "session=abc" }),
}));
vi.mock("next-intl/server", () => ({
  getLocale: async () => state.locale,
  getTranslations: async (scope?: string | { namespace?: string }) => {
    const namespace = typeof scope === "string" ? scope : scope?.namespace;
    return (key: string) =>
      state.messages[namespace ?? ""]?.[key] ?? `${namespace}.${key}`;
  },
}));
vi.mock("@/shared/lib/auth/org-context", () => ({ getOrgContext }));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { listUserAccounts } },
}));
vi.mock("../../services/queries/two-factor-state-query", () => ({
  getTwoFactorStateQuery: readFactor,
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { linkSocial: vi.fn(), unlinkAccount: vi.fn() },
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return state.config;
  },
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return state.config;
  },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import { SignInMethodsSection } from "../sign-in-methods-section";
import { slots } from "../../slots";

const USER_ID = "11111111-1111-4111-8111-111111111111";

const PASSWORD_ROW = {
  id: "row-password",
  providerId: "credential",
  accountId: USER_ID,
};
const GITHUB_ROW = {
  id: "row-github",
  providerId: "github",
  accountId: "gh-1",
};
const GOOGLE_ROW = {
  id: "row-google",
  providerId: "google",
  accountId: "g-1",
};

function useConfig(config: Record<string, unknown>) {
  state.config = config;
}

function useSession(overrides: Record<string, unknown> = {}) {
  getOrgContext.mockResolvedValue({
    userId: USER_ID,
    organizationId: "org-1",
    orgRole: "member",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "UTC",
    ...overrides,
  });
}

async function renderSection(locale: "en" | "pl" = "en") {
  state.locale = locale;
  const authMessages: Record<string, unknown> =
    locale === "en" ? authEn : authPl;
  state.messages = {
    auth: Object.fromEntries(
      Object.entries(authMessages).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    ),
  };
  const element = (await SignInMethodsSection({
    userId: USER_ID,
  })) as ReactElement | null;
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return {
    element,
    ...render(
      <TestIntlProvider locale={locale} messages={messages}>
        {element}
      </TestIntlProvider>,
    ),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.config = {
    auth: { socialProviders: [{ id: "google" }, { id: "github" }] },
  };
  vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "id-g");
  vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "secret-g");
  vi.stubEnv("AUTH_GITHUB_CLIENT_ID", "id-h");
  vi.stubEnv("AUTH_GITHUB_CLIENT_SECRET", "secret-h");
  useSession();
  readFactor.mockResolvedValue({ status: "off" });
  listUserAccounts.mockResolvedValue([PASSWORD_ROW, GITHUB_ROW]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("SignInMethodsSection", () => {
  it("shows the title, the password, the linked GitHub with Disconnect and Google with Connect", async () => {
    await renderSection();

    expect(screen.getByText("Sign-in methods")).toBeVisible();
    expect(screen.getByText("Password")).toBeVisible();
    expect(screen.getByText("GitHub")).toBeVisible();
    expect(screen.getByText("Google")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Disconnect" })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole("button", { name: "Connect" })).toHaveLength(1);
  });

  it("shows the Polish title", async () => {
    await renderSection("pl");

    expect(screen.getByText("Metody logowania")).toBeVisible();
    expect(screen.getByRole("button", { name: "Połącz" })).toBeVisible();
  });

  it("lists the accounts of the request's session through the auth api", async () => {
    await renderSection();

    expect(listUserAccounts).toHaveBeenCalledTimes(1);
    const call = listUserAccounts.mock.calls[0]?.[0] as { headers: Headers };
    expect(call.headers.get("cookie")).toBe("session=abc");
  });

  it("offers no Disconnect for the only linked provider and shows the hint", async () => {
    listUserAccounts.mockResolvedValue([GOOGLE_ROW]);

    await renderSection();

    expect(
      screen.queryByRole("button", { name: "Disconnect" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("You cannot disconnect your only sign-in method."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Connect" })).toBeVisible();
  });

  it("is read-only while impersonating", async () => {
    useSession({ impersonatedBy: "22222222-2222-4222-8222-222222222222" });

    await renderSection();

    expect(screen.getByText("GitHub")).toBeVisible();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("does not offer Connect to a superadmin by default but keeps Disconnect", async () => {
    useSession({ userRole: "superadmin" });

    await renderSection();

    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeVisible();
  });

  it("does not offer Connect to a superadmin when the switch is explicitly false", async () => {
    useConfig({
      auth: {
        socialProviders: [{ id: "google" }, { id: "github" }],
        socialSignInForSuperadmin: false,
      },
    });
    useSession({ userRole: "superadmin" });

    await renderSection();

    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
  });

  it("offers Connect to a superadmin when socialSignInForSuperadmin is true", async () => {
    useConfig({
      auth: {
        socialProviders: [{ id: "google" }, { id: "github" }],
        socialSignInForSuperadmin: true,
      },
    });
    useSession({ userRole: "superadmin" });

    await renderSection();

    expect(screen.getByRole("button", { name: "Connect" })).toBeVisible();
  });

  it("offers Connect to an admin even when the superadmin switch is off", async () => {
    useSession({ userRole: "admin" });

    await renderSection();

    expect(screen.getByRole("button", { name: "Connect" })).toBeVisible();
  });

  it("does not offer a provider whose credentials are missing", async () => {
    vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "");
    vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "");

    await renderSection();

    expect(screen.queryByText("Google")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
  });

  it("renders nothing when no provider is configured and the user has no social account", async () => {
    useConfig({});
    listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

    const { element, container } = await renderSection();

    expect(element).toBeNull();
    expect(container).toBeEmptyDOMElement();
  });

  it("still renders when no provider is configured but the user has a linked social account", async () => {
    useConfig({});
    listUserAccounts.mockResolvedValue([PASSWORD_ROW, GITHUB_ROW]);

    await renderSection();

    expect(screen.getByText("Sign-in methods")).toBeVisible();
    expect(screen.getByText("GitHub")).toBeVisible();
  });

  it("rejects without listing accounts when there is no session", async () => {
    getOrgContext.mockRejectedValue(new Error("NEXT_REDIRECT"));

    await expect(renderSection()).rejects.toThrow("NEXT_REDIRECT");
    expect(listUserAccounts).not.toHaveBeenCalled();
  });

  it("rejects when the account list cannot be read", async () => {
    listUserAccounts.mockRejectedValue(new Error("unauthorized"));

    await expect(renderSection()).rejects.toThrow("unauthorized");
  });
});

describe("SignInMethodsSection for a password-only user", () => {
  it("shows the password row and the configured provider with Connect instead of rendering nothing", async () => {
    useConfig({ auth: { socialProviders: [{ id: "google" }] } });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

    const { element } = await renderSection();

    expect(element).not.toBeNull();
    expect(screen.getByText("Password")).toBeVisible();
    expect(screen.getByText("Google")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Connect" })).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Disconnect" }),
    ).not.toBeInTheDocument();
  });
});

describe("SignInMethodsSection with magic link", () => {
  const EMAIL_LINK_HINT =
    "Always available: you sign in with a link sent to your email address.";

  function emailLinkRow() {
    const row = screen
      .queryAllByRole("listitem")
      .find((item) => within(item).queryByText("Email link") !== null);
    if (row === undefined) {
      throw new Error("no Email link row");
    }
    return row;
  }

  it.each([
    ["passwords on", { magicLink: true }],
    ["passwords off", { magicLink: true, password: { enabled: false } }],
  ])(
    "renders the Email link row without social providers: %s",
    async (_label, auth) => {
      useConfig({ auth });
      listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

      await renderSection();

      expect(screen.getByText("Sign-in methods")).toBeVisible();
      expect(emailLinkRow()).toBeVisible();
      expect(screen.getByText(EMAIL_LINK_HINT)).toBeVisible();
      expect(screen.queryAllByRole("button")).toHaveLength(0);
    },
  );

  it("renders the Email link row for a user with no linked account", async () => {
    useConfig({ auth: { magicLink: true } });
    listUserAccounts.mockResolvedValue([]);

    await renderSection();

    expect(emailLinkRow()).toBeVisible();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("shows the Polish row and hint", async () => {
    useConfig({ auth: { magicLink: true } });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

    await renderSection("pl");

    expect(screen.getByText("Link e-mail")).toBeVisible();
    expect(
      screen.getByText(
        "Zawsze dostępna: logujesz się linkiem wysłanym na Twój adres e-mail.",
      ),
    ).toBeVisible();
  });

  it("keeps Disconnect on the linked provider and none on the Email link row", async () => {
    useConfig({
      auth: {
        magicLink: true,
        socialProviders: [{ id: "google" }, { id: "github" }],
      },
    });

    await renderSection();

    expect(within(emailLinkRow()).queryByRole("button")).toBeNull();
    expect(screen.getAllByRole("button", { name: "Disconnect" })).toHaveLength(
      1,
    );
    expect(screen.getAllByRole("button", { name: "Connect" })).toHaveLength(1);
  });

  it("offers no Disconnect for the only linked account, which the server refuses to unlink", async () => {
    useConfig({
      auth: { magicLink: true, socialProviders: [{ id: "google" }] },
    });
    listUserAccounts.mockResolvedValue([GOOGLE_ROW]);

    await renderSection();

    expect(emailLinkRow()).toBeVisible();
    expect(screen.getByText("Google")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Disconnect" }),
    ).not.toBeInTheDocument();
  });

  it("shows no Email link row when magic link is off", async () => {
    useConfig({
      auth: { magicLink: false, socialProviders: [{ id: "google" }] },
    });

    await renderSection();

    expect(screen.getByText("Sign-in methods")).toBeVisible();
    expect(screen.queryByText("Email link")).not.toBeInTheDocument();
    expect(screen.queryByText(EMAIL_LINK_HINT)).not.toBeInTheDocument();
  });

  it("stays hidden when magic link is false and no provider is configured", async () => {
    useConfig({ auth: { magicLink: false } });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

    const { element } = await renderSection();

    expect(element).toBeNull();
  });
});

describe("SignInMethodsSection rows by password and magic link mode", () => {
  const GOOGLE_ONLY = [{ id: "google" }];

  function row(label: string) {
    const found = screen
      .queryAllByRole("listitem")
      .find((item) => within(item).queryByText(label) !== null);
    if (found === undefined) {
      throw new Error(`no ${label} row`);
    }
    return found;
  }

  it.each([
    ["en", "Password", "Email link", "Disconnect"],
    ["pl", "Hasło", "Link e-mail", "Odłącz"],
  ] as const)(
    "lists Google with Disconnect and the email link, no password, with passwords off: %s",
    async (locale, password, emailLink, disconnect) => {
      useConfig({
        auth: {
          magicLink: true,
          password: { enabled: false },
          socialProviders: GOOGLE_ONLY,
        },
      });
      listUserAccounts.mockResolvedValue([PASSWORD_ROW, GOOGLE_ROW]);

      await renderSection(locale);

      expect(screen.queryByText(password)).not.toBeInTheDocument();
      expect(
        within(row("Google")).getByRole("button", { name: disconnect }),
      ).toBeEnabled();
      expect(within(row(emailLink)).queryByRole("button")).toBeNull();
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
    },
  );

  it("lists only the email link for a password-only user with passwords off", async () => {
    useConfig({ auth: { magicLink: true, password: { enabled: false } } });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

    await renderSection();

    expect(screen.queryByText("Password")).not.toBeInTheDocument();
    expect(row("Email link")).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("keeps the Password row next to Google and the email link with passwords on", async () => {
    useConfig({ auth: { magicLink: true, socialProviders: GOOGLE_ONLY } });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW, GOOGLE_ROW]);

    await renderSection();

    expect(within(row("Password")).queryByRole("button")).toBeNull();
    expect(
      within(row("Google")).getByRole("button", { name: "Disconnect" }),
    ).toBeEnabled();
    expect(row("Email link")).toBeVisible();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it.each([
    [
      "en, passwords on",
      "en",
      { magicLink: true },
      "You cannot disconnect your only sign-in method.",
      "Disconnect",
      "Email link",
    ],
    [
      "pl, passwords on",
      "pl",
      { magicLink: true },
      "Nie możesz odłączyć jedynej metody logowania.",
      "Odłącz",
      "Link e-mail",
    ],
    [
      "en, passwords off",
      "en",
      { magicLink: true, password: { enabled: false } },
      "You cannot disconnect your only sign-in method.",
      "Disconnect",
      "Email link",
    ],
  ] as const)(
    "shows neither Disconnect nor the only-method hint for a Google-only user with magic link on: %s",
    async (_label, locale, auth, hint, disconnect, emailLink) => {
      useConfig({ auth: { ...auth, socialProviders: GOOGLE_ONLY } });
      listUserAccounts.mockResolvedValue([GOOGLE_ROW]);

      await renderSection(locale);

      expect(screen.queryByText(hint)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: disconnect }),
      ).not.toBeInTheDocument();
      expect(row("Google")).toBeVisible();
      expect(row(emailLink)).toBeVisible();
    },
  );

  it.each([
    ["en", "You cannot disconnect your only sign-in method.", "Disconnect"],
    ["pl", "Nie możesz odłączyć jedynej metody logowania.", "Odłącz"],
  ] as const)(
    "keeps the only-method hint for a Google-only user with magic link off: %s",
    async (locale, hint, disconnect) => {
      useConfig({ auth: { magicLink: false, socialProviders: GOOGLE_ONLY } });
      listUserAccounts.mockResolvedValue([GOOGLE_ROW]);

      await renderSection(locale);

      expect(screen.getByText(hint)).toBeVisible();
      expect(
        screen.queryByRole("button", { name: disconnect }),
      ).not.toBeInTheDocument();
      expect(screen.getAllByRole("listitem")).toHaveLength(1);
    },
  );
});

describe("SignInMethodsSection description", () => {
  const CONNECT_EN =
    "Connect your account to an external provider to sign in without a password.";
  const CONNECT_PL =
    "Połącz konto z zewnętrznym dostawcą, aby logować się bez hasła.";
  const WAYS_EN = "Ways you can sign in to your account.";
  const WAYS_PL = "Sposoby logowania na Twoje konto.";
  const PASSWORDS_ON = { magicLink: true };
  const PASSWORDS_OFF = { magicLink: true, password: { enabled: false } };

  it.each([
    ["en, passwords on", "en", PASSWORDS_ON, WAYS_EN, CONNECT_EN],
    ["en, passwords off", "en", PASSWORDS_OFF, WAYS_EN, CONNECT_EN],
    ["pl, passwords on", "pl", PASSWORDS_ON, WAYS_PL, CONNECT_PL],
    ["pl, passwords off", "pl", PASSWORDS_OFF, WAYS_PL, CONNECT_PL],
  ] as const)(
    "does not mention an external provider when none is configured: %s",
    async (_label, locale, auth, shown, hidden) => {
      useConfig({ auth });
      listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

      await renderSection(locale);

      expect(screen.getByText(shown)).toBeVisible();
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
    },
  );

  it.each([
    ["en, passwords on", "en", PASSWORDS_ON, CONNECT_EN, WAYS_EN],
    ["en, passwords off", "en", PASSWORDS_OFF, CONNECT_EN, WAYS_EN],
    ["pl, passwords on", "pl", PASSWORDS_ON, CONNECT_PL, WAYS_PL],
    ["pl, passwords off", "pl", PASSWORDS_OFF, CONNECT_PL, WAYS_PL],
  ] as const)(
    "is unchanged with a configured provider: %s",
    async (_label, locale, auth, shown, hidden) => {
      useConfig({ auth: { ...auth, socialProviders: [{ id: "google" }] } });
      listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

      await renderSection(locale);

      expect(screen.getByText(shown)).toBeVisible();
      expect(screen.queryByText(hidden)).not.toBeInTheDocument();
    },
  );

  it("is unchanged when the only configured provider is already linked", async () => {
    useConfig({ auth: { socialProviders: [{ id: "google" }] } });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW, GOOGLE_ROW]);

    await renderSection();

    expect(screen.getByText(CONNECT_EN)).toBeVisible();
  });

  it("treats a provider without credentials as not configured", async () => {
    vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "");
    vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "");
    useConfig({
      auth: { magicLink: true, socialProviders: [{ id: "google" }] },
    });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

    await renderSection();

    expect(screen.getByText(WAYS_EN)).toBeVisible();
    expect(screen.queryByText(CONNECT_EN)).not.toBeInTheDocument();
  });

  it("does not offer connecting when a linked provider is no longer configured", async () => {
    useConfig({});
    listUserAccounts.mockResolvedValue([PASSWORD_ROW, GITHUB_ROW]);

    await renderSection();

    expect(screen.getByText(WAYS_EN)).toBeVisible();
    expect(screen.queryByText(CONNECT_EN)).not.toBeInTheDocument();
  });
});

describe("SignInMethodsSection provider labels", () => {
  it("uses the label from the settings for a linked provider", async () => {
    useConfig({
      auth: {
        socialProviders: [{ id: "github", label: "Company GitHub" }],
      },
    });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW, GITHUB_ROW]);

    await renderSection();

    expect(screen.getByText("Company GitHub")).toBeVisible();
    expect(screen.queryByText("GitHub")).not.toBeInTheDocument();
  });

  it("uses the label from the settings for a provider offered with Connect", async () => {
    useConfig({
      auth: {
        socialProviders: [{ id: "github", label: "Company GitHub" }],
      },
    });
    listUserAccounts.mockResolvedValue([PASSWORD_ROW]);

    await renderSection();

    expect(screen.getByText("Company GitHub")).toBeVisible();
    expect(screen.getByRole("button", { name: "Connect" })).toBeVisible();
  });

  it("shows the raw provider id for a linked provider that is neither tested nor configured", async () => {
    useConfig({ auth: { socialProviders: [{ id: "google" }] } });
    listUserAccounts.mockResolvedValue([
      PASSWORD_ROW,
      { id: "row-okta", providerId: "okta", accountId: "okta-1" },
    ]);

    await renderSection();

    expect(screen.getByText("okta")).toBeVisible();
    expect(screen.getAllByRole("button", { name: "Disconnect" })).toHaveLength(
      1,
    );
  });
});

describe("auth slot contribution of the section", () => {
  it("adds one contribution to account.sections with priority 50", () => {
    expect(slots.filter(({ id }) => id === "auth.sign-in-methods")).toEqual([
      {
        slot: "account.sections",
        id: "auth.sign-in-methods",
        priority: 50,
        component: expect.any(Function),
      },
    ]);
  });

  it("loads the section component", async () => {
    const loaded = await slots
      .find(({ id }) => id === "auth.sign-in-methods")
      ?.component();

    expect(loaded?.default).toBe(SignInMethodsSection);
  });
});

describe("SignInMethodsSection with two-factor authentication", () => {
  const ON = { status: "on", remainingBackupCodes: 7 };
  const REFUSED_EN = "Not available while two-factor authentication is on.";
  const REFUSED_PL =
    "Niedostępne, gdy włączone jest uwierzytelnianie dwuskładnikowe.";
  const ALWAYS_EN =
    "Always available: you sign in with a link sent to your email address.";
  const ALWAYS_PL =
    "Zawsze dostępna: logujesz się linkiem wysłanym na Twój adres e-mail.";

  function useFactorSetting(twoFactor: boolean) {
    useConfig({
      auth: {
        twoFactor,
        magicLink: true,
        socialProviders: [{ id: "google" }, { id: "github" }],
      },
    });
  }

  function row(name: string): HTMLElement {
    const item = screen.getByText(name).closest("li");
    expect(item).not.toBeNull();
    return item as HTMLElement;
  }

  it.each([
    ["en", REFUSED_EN, ALWAYS_EN, "Email link", "Password"],
    ["pl", REFUSED_PL, ALWAYS_PL, "Link e-mail", "Hasło"],
  ] as const)(
    "says in %s that the email link and the linked provider are refused",
    async (locale, refused, always, emailLink, password) => {
      useFactorSetting(true);
      readFactor.mockResolvedValue(ON);

      await renderSection(locale);

      expect(within(row(emailLink)).getByText(refused)).toBeVisible();
      expect(within(row("GitHub")).getByText(refused)).toBeVisible();
      expect(within(row(password)).queryByText(refused)).toBeNull();
      expect(within(row("Google")).queryByText(refused)).toBeNull();
      expect(screen.queryByText(always)).not.toBeInTheDocument();
    },
  );

  it("still lets the user disconnect the refused provider", async () => {
    useFactorSetting(true);
    readFactor.mockResolvedValue(ON);

    await renderSection();

    expect(
      within(row("GitHub")).getByRole("button", { name: "Disconnect" }),
    ).toBeEnabled();
  });

  it("says the same while someone acts as this user", async () => {
    useFactorSetting(true);
    readFactor.mockResolvedValue(ON);
    useSession({ impersonatedBy: "22222222-2222-4222-8222-222222222222" });

    await renderSection();

    expect(within(row("Email link")).getByText(REFUSED_EN)).toBeVisible();
    expect(within(row("GitHub")).getByText(REFUSED_EN)).toBeVisible();
  });

  it.each([
    ["the factor off", true, { status: "off" }],
    ["no password", true, { status: "needs-password" }],
    ["the factor on but the setting off", false, ON],
  ])("keeps today's description with %s", async (_case, setting, factor) => {
    useFactorSetting(setting);
    readFactor.mockResolvedValue(factor);

    await renderSection();

    expect(within(row("Email link")).getByText(ALWAYS_EN)).toBeVisible();
    expect(screen.queryByText(REFUSED_EN)).not.toBeInTheDocument();
  });

  it("does not promise anything when the state cannot be read", async () => {
    useFactorSetting(true);
    readFactor.mockRejectedValue(new Error("database down"));

    await expect(renderSection()).rejects.toThrow("database down");
  });
});
