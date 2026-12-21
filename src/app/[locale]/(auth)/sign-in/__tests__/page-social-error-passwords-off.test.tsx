import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";

const { gatoConfig, mockSocial, toastError } = vi.hoisted(() => ({
  gatoConfig: { auth: {} } as { auth: Record<string, unknown> },
  mockSocial: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock("@/modules.generated", () => ({ moduleSlots: [] }));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));
vi.mock("@/gato.config", () => ({ default: gatoConfig }));
vi.mock("@/env", () => ({
  env: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: true },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: vi.fn(), social: mockSocial, magicLink: vi.fn() },
  },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SocialProvidersContribution from "@/features/auth/components/social-providers-contribution";
import { SignInForm } from "@/features/auth/components/sign-in-form";
import SignInPage from "../page";

const PASSWORDS_OFF = {
  magicLink: true,
  password: { enabled: false },
  socialProviders: [{ id: "google" }],
};
const PASSWORDS_ON = {
  magicLink: true,
  socialProviders: [{ id: "google" }],
};

function renderIn(locale: "en" | "pl", element: React.ReactNode) {
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      {element}
    </TestIntlProvider>,
  );
}

async function renderPage(
  locale: "en" | "pl",
  searchParams: Record<string, string | string[]>,
) {
  return renderIn(
    locale,
    await SignInPage({
      params: Promise.resolve({ locale }),
      searchParams: Promise.resolve(searchParams),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  gatoConfig.auth = PASSWORDS_OFF;
  vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "google-id");
  vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "google-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sign-in page callback errors with passwords off", () => {
  it.each([
    [
      "en",
      "account_not_linked",
      "An account with this email already exists. Sign in with an email link, then connect Google on your account page.",
    ],
    [
      "en",
      "SOCIAL_SIGN_IN_NOT_ALLOWED",
      "This account cannot sign in with Google. Sign in with an email link.",
    ],
    [
      "en",
      "weird",
      "Could not sign in with the external provider. Try again or use an email link.",
    ],
    [
      "en",
      "signup_disabled",
      "There is no account for this identity yet. Ask an administrator to add you.",
    ],
    [
      "pl",
      "account_not_linked",
      "Konto z tym adresem e-mail już istnieje. Zaloguj się linkiem z maila, a potem połącz Google na stronie konta.",
    ],
    [
      "pl",
      "SOCIAL_SIGN_IN_NOT_ALLOWED",
      "To konto nie może logować się przez Google. Zaloguj się linkiem z maila.",
    ],
    [
      "pl",
      "weird",
      "Nie udało się zalogować przez zewnętrznego dostawcę. Spróbuj ponownie albo użyj linku z maila.",
    ],
    [
      "pl",
      "signup_disabled",
      "Nie ma jeszcze konta dla tej tożsamości. Poproś administratora o dodanie konta.",
    ],
  ] as const)("shows in %s for %s: %s", async (locale, error, text) => {
    await renderPage(locale, { error, provider: "google" });

    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(text);
  });

  it("keeps the magic-link error text", async () => {
    await renderPage("en", { method: "magic-link", error: "weird" });

    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(
      "Could not sign you in with this link. Request a new one.",
    );
  });

  it("keeps the password text when passwords are on", async () => {
    gatoConfig.auth = PASSWORDS_ON;

    await renderPage("en", { error: "weird", provider: "google" });

    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError).toHaveBeenCalledWith(
      "Could not sign in with the external provider. Try again or use your password.",
    );
  });
});

describe("a provider button that fails on the sign-in form", () => {
  async function clickGoogle(passwordEnabled: boolean) {
    renderIn(
      "en",
      <SignInForm
        passwordEnabled={passwordEnabled}
        magicLink={{ expiresInMinutes: 15 }}
        slots={{
          methods: await SocialProvidersContribution({
            locale: "en",
            mode: "sign-in",
          }),
        }}
      />,
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
  }

  it("names no password when the provider answers with an error and passwords are off", async () => {
    mockSocial.mockResolvedValue({ error: { message: "x" } });

    await clickGoogle(false);

    expect(toastError).toHaveBeenCalledWith(
      "Could not sign in with the external provider. Try again or use an email link.",
    );
  });

  it("names no password when the request fails and passwords are off", async () => {
    mockSocial.mockRejectedValue(new Error("network down"));

    await clickGoogle(false);

    expect(toastError).toHaveBeenCalledWith(
      "Could not sign in with the external provider. Try again or use an email link.",
    );
  });

  it("keeps the password text when passwords are on", async () => {
    gatoConfig.auth = PASSWORDS_ON;
    mockSocial.mockResolvedValue({ error: { message: "x" } });

    await clickGoogle(true);

    expect(toastError).toHaveBeenCalledWith(
      "Could not sign in with the external provider. Try again or use your password.",
    );
  });
});
