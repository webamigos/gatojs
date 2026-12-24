import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";

const { state, findToken, findUser } = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown>, locale: "en" as "en" | "pl" },
  findToken: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    verification: { findFirst: findToken },
    user: {
      findUnique: findUser,
      findUniqueOrThrow: findUser,
      findFirst: findUser,
      findFirstOrThrow: findUser,
    },
  },
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return state.config;
  },
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const auth = {
    en: (await import("@/features/auth/i18n/en.json")).default,
    pl: (await import("@/features/auth/i18n/pl.json")).default,
  };
  return {
    setRequestLocale: vi.fn(),
    getLocale: vi.fn(async () => state.locale),
    getTranslations: vi.fn(async () =>
      createTranslator({
        locale: state.locale,
        messages: { auth: auth[state.locale] },
        namespace: "auth",
      }),
    ),
  };
});

import { secondFactorMagicLinkRedirect } from "@/shared/lib/auth/two-factor-magic-link";
import { twoFactorPageHref } from "@/shared/lib/auth/two-factor-url";
import MagicLinkPage from "../page";

const SECOND_FACTOR_EN = "Sign in with your password and a code from your app.";
const SECOND_FACTOR_PL = "Zaloguj się hasłem i kodem z aplikacji.";

const ANNA_TOKEN = "fixture-token-anna";
const BASIA_TOKEN = "fixture-token-basia";
const ANNA_IDENTIFIER =
  "magic-link:vuSGIHype4y-uIV3LS3vp4V7Qhm00tLKppYjJFzoIRM";
const BASIA_IDENTIFIER =
  "magic-link:NsFXlFaka91RZ3Ao_Q9UM82R43cKiAT8vkWly863VJc";

interface UserFilter {
  email?: string | { equals: string };
  twoFactorEnabled?: boolean;
}

let linkEmails: Record<string, string>;
let users: { email: string; twoFactorEnabled: boolean | null }[];

function wantedEmail(email: UserFilter["email"]): string | undefined {
  return typeof email === "object" ? email.equals.toLowerCase() : email;
}

async function openPage(
  token: string,
  locale: "en" | "pl" = "en",
  query: { next?: string | string[] } = { next: "/invoices" },
) {
  state.locale = locale;
  const page = await MagicLinkPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve({ token, ...query }),
  });
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  render(
    <TestIntlProvider locale={locale} messages={messages}>
      {page}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  state.config = { auth: { magicLink: true, twoFactor: true } };
  linkEmails = {
    [ANNA_IDENTIFIER]: "anna@example.com",
    [BASIA_IDENTIFIER]: "basia@example.com",
  };
  users = [
    { email: "anna@example.com", twoFactorEnabled: true },
    { email: "basia@example.com", twoFactorEnabled: false },
    { email: "celina@example.com", twoFactorEnabled: null },
  ];
  findToken.mockImplementation(
    async ({ where }: { where: { identifier: string } }) => {
      const email = linkEmails[where.identifier];
      return email === undefined
        ? null
        : { value: JSON.stringify({ type: "magic-link", email }) };
    },
  );
  findUser.mockImplementation(async ({ where }: { where: UserFilter }) => {
    const email = wantedEmail(where.email);
    return (
      users.find(
        (user) =>
          (email === undefined || user.email === email) &&
          (where.twoFactorEnabled === undefined ||
            user.twoFactorEnabled === where.twoFactorEnabled),
      ) ?? null
    );
  });
});

describe("magic link landing page and the second factor", () => {
  it.each([
    ["en", SECOND_FACTOR_EN, "/en/sign-in"],
    ["pl", SECOND_FACTOR_PL, "/sign-in"],
  ] as const)(
    "sends a user with the factor on to the password in %s",
    async (locale, text, signIn) => {
      await openPage(ANNA_TOKEN, locale);

      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(
        screen
          .getAllByRole("link")
          .map((link) => link.getAttribute("href")?.split("?")[0]),
      ).toEqual([signIn]);
      expect(document.body.innerHTML).not.toContain(ANNA_TOKEN);
    },
  );

  it("knows the user when the link was asked for with capital letters", async () => {
    linkEmails[ANNA_IDENTIFIER] = "Anna@Example.COM";

    await openPage(ANNA_TOKEN);

    expect(screen.getByText(SECOND_FACTOR_EN)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it.each(["basia@example.com", "celina@example.com", "nobody@example.com"])(
    "lets %s continue although another user has the factor on",
    async (email) => {
      linkEmails[BASIA_IDENTIFIER] = email;

      await openPage(BASIA_TOKEN);

      expect(
        screen.getByRole("button", { name: `Continue as ${email}` }),
      ).toBeInTheDocument();
      expect(screen.queryByText(SECOND_FACTOR_EN)).not.toBeInTheDocument();
    },
  );

  it("keeps the invalid-link text for an unknown token", async () => {
    await openPage("another-token");

    expect(
      screen.getByText(
        "This sign-in link has expired or was already used. Request a new one.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(SECOND_FACTOR_EN)).not.toBeInTheDocument();
  });

  it("changes nothing with the setting off", async () => {
    state.config = { auth: { magicLink: true } };

    await openPage(ANNA_TOKEN);

    expect(
      screen.getByRole("button", { name: "Continue as anna@example.com" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(SECOND_FACTOR_EN)).not.toBeInTheDocument();
  });

  it("does not offer Continue when the user cannot be read", async () => {
    findUser.mockRejectedValue(new Error("database down"));

    await expect(openPage(ANNA_TOKEN)).rejects.toThrow("database down");
  });
});

describe("magic link landing page and the next path of a refused user", () => {
  function signInAddress(): string | null {
    return screen.getByRole("link").getAttribute("href");
  }

  it.each([
    ["en", "/en/sign-in?next=%2Finvoices%3Fpage%3D2"],
    ["pl", "/sign-in?next=%2Finvoices%3Fpage%3D2"],
  ] as const)(
    "links to sign-in with the next path in %s",
    async (locale, address) => {
      await openPage(ANNA_TOKEN, locale, { next: "/invoices?page=2" });

      expect(signInAddress()).toBe(address);
    },
  );

  it("takes the first of two next paths", async () => {
    await openPage(ANNA_TOKEN, "en", {
      next: ["/invoices", "//evil.example"],
    });

    expect(signInAddress()).toBe("/en/sign-in?next=%2Finvoices");
  });

  it.each([
    [{}],
    [{ next: "" }],
    [{ next: "//evil.example" }],
    [{ next: "https://evil.example" }],
    [{ next: "/\\evil.example" }],
    [{ next: "/en//evil.example" }],
    [{ next: "/pl//evil.example" }],
    [{ next: "javascript:alert(1)" }],
    [{ next: "/\n/evil.example" }],
    [{ next: ["//evil.example", "/invoices"] }],
  ])("links to the bare sign-in page for %j", async (query) => {
    await openPage(ANNA_TOKEN, "en", query);

    expect(signInAddress()).toBe("/en/sign-in");
  });
});

describe("a factor turned on between opening the link and Continue", () => {
  const assign = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("location", { ...window.location, assign });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function refusedAt(next: string): Promise<URL> {
    await openPage(BASIA_TOKEN, "en", { next });
    users = [{ email: "basia@example.com", twoFactorEnabled: true }];
    await userEvent
      .setup()
      .click(
        screen.getByRole("button", { name: "Continue as basia@example.com" }),
      );
    const verify = new URL(
      String(assign.mock.calls[0]?.[0]),
      "http://localhost:3000",
    ).searchParams;
    const address = await secondFactorMagicLinkRedirect({
      token: verify.get("token") ?? undefined,
      errorCallbackURL: verify.get("errorCallbackURL") ?? undefined,
      appUrl: "http://localhost:3000",
      now: new Date(),
    });
    return new URL(address ?? "");
  }

  it("keeps the next path up to the code page", async () => {
    const signIn = await refusedAt("/invoices?page=2");

    expect(signIn.href).toBe(
      "http://localhost:3000/en/sign-in?method=magic-link&next=%2Finvoices%3Fpage%3D2&error=SECOND_FACTOR_REQUIRED",
    );
    expect(twoFactorPageHref(signIn)).toBe(
      "/en/two-factor?method=magic-link&next=%2Finvoices%3Fpage%3D2&error=SECOND_FACTOR_REQUIRED",
    );
  });

  it.each(["//evil.example", "https://evil.example", "/\\evil.example"])(
    "carries no next for %j",
    async (next) => {
      expect((await refusedAt(next)).href).toBe(
        "http://localhost:3000/en/sign-in?method=magic-link&error=SECOND_FACTOR_REQUIRED",
      );
    },
  );
});
