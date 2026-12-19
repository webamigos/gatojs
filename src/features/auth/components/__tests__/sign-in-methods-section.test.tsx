import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { state, getOrgContext, listUserAccounts } = vi.hoisted(() => ({
  state: {
    locale: "en" as "en" | "pl",
    config: {} as Record<string, unknown>,
    messages: {} as Record<string, Record<string, string>>,
  },
  getOrgContext: vi.fn(),
  listUserAccounts: vi.fn(),
}));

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
