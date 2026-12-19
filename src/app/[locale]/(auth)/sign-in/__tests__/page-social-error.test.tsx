import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";

const { toastSpies } = vi.hoisted(() => ({
  toastSpies: {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: toastSpies }));
vi.mock("@/modules.generated", () => ({ moduleSlots: [] }));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));
vi.mock("@/gato.config", () => ({
  default: {
    auth: {
      socialProviders: [{ id: "google" }, { id: "github" }],
    },
  },
}));
vi.mock("@/env", () => ({
  env: {
    MULTI_ORG: false,
    AUTH_PUBLIC_SIGNUP: true,
    AUTH_GOOGLE_CLIENT_ID: "google-id",
    AUTH_GOOGLE_CLIENT_SECRET: "google-secret",
    AUTH_GITHUB_CLIENT_ID: "github-id",
    AUTH_GITHUB_CLIENT_SECRET: "github-secret",
  },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signIn: { email: vi.fn(), social: vi.fn() } },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SignInPage from "../page";

async function renderPage(
  locale: "en" | "pl",
  searchParams: Record<string, string | string[]>,
) {
  process.env.AUTH_GOOGLE_CLIENT_ID = "google-id";
  process.env.AUTH_GOOGLE_CLIENT_SECRET = "google-secret";
  process.env.AUTH_GITHUB_CLIENT_ID = "github-id";
  process.env.AUTH_GITHUB_CLIENT_SECRET = "github-secret";
  const page = await SignInPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(searchParams),
  });
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      {page}
    </TestIntlProvider>,
  );
}

function allToastText(): string {
  return JSON.stringify(
    Object.values(toastSpies).flatMap((spy) => spy.mock.calls),
  );
}

function noToastAtAll() {
  for (const spy of Object.values(toastSpies)) {
    expect(spy).not.toHaveBeenCalled();
  }
}

const NOT_LINKED_EN =
  "An account with this email already exists. Sign in with your password, then connect Google on your account page.";
const GENERIC_EN =
  "Could not sign in with the external provider. Try again or use your password.";

describe("sign-in page callback errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the account-not-linked text with the configured provider label", async () => {
    await renderPage("en", { error: "account_not_linked", provider: "google" });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(NOT_LINKED_EN);
  });

  it("shows the generic text when the provider in the query is not configured", async () => {
    await renderPage("en", { error: "account_not_linked", provider: "evil" });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(GENERIC_EN);
  });

  it("does not put the provider text from the query into the toast", async () => {
    await renderPage("en", {
      error: "account_not_linked",
      provider: "<b>Attacker</b>",
    });

    expect(allToastText()).not.toContain("Attacker");
    expect(toastSpies.error).toHaveBeenCalledWith(GENERIC_EN);
  });

  it("uses the first value when provider is repeated", async () => {
    await renderPage("en", {
      error: "account_not_linked",
      provider: ["google", "evil"],
    });

    expect(toastSpies.error).toHaveBeenCalledWith(NOT_LINKED_EN);
  });

  it("uses the first value when error is repeated", async () => {
    await renderPage("en", {
      error: ["account_not_linked", "weird"],
      provider: "google",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(NOT_LINKED_EN);
  });

  it("shows nothing for a cancelled consent", async () => {
    await renderPage("en", { error: "access_denied", provider: "google" });

    noToastAtAll();
  });

  it("shows nothing without an error", async () => {
    await renderPage("en", { provider: "google" });

    noToastAtAll();
  });

  it("shows the generic text for an unknown code", async () => {
    await renderPage("en", { error: "weird" });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(GENERIC_EN);
  });

  it("shows only the mapped text and never error_description", async () => {
    await renderPage("en", {
      error: "account_not_linked",
      provider: "google",
      error_description: "<script>alert(1)</script>",
    });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(NOT_LINKED_EN);
    expect(allToastText()).not.toContain("alert(1)");
    expect(document.body.innerHTML).not.toContain("alert(1)");
    expect(document.body.textContent).not.toContain("script");
  });

  it("never renders raw query text from an unknown code", async () => {
    await renderPage("en", {
      error: "Visit evil.example to unlock your account",
      error_description: "Visit evil.example now",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(GENERIC_EN);
    expect(allToastText()).not.toContain("evil.example");
    expect(document.body.textContent).not.toContain("evil.example");
  });

  it("shows the impersonation text in Polish with the provider label", async () => {
    await renderPage("pl", {
      error: "IMPERSONATION_BLOCKED",
      provider: "github",
    });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(
      "Zakończ działanie jako inny użytkownik, zanim zalogujesz się przez GitHub.",
    );
  });

  it("shows the invite-only text for SIGNUP_DISABLED", async () => {
    await renderPage("pl", { error: "SIGNUP_DISABLED" });

    expect(toastSpies.error).toHaveBeenCalledWith("Rejestracja jest wyłączona");
  });

  it("shows the sign-up-first text for signup_disabled", async () => {
    await renderPage("en", { error: "signup_disabled" });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "There is no account for this identity yet. Sign up first.",
    );
  });

  it("shows the confirm-email text for email_not_verified", async () => {
    await renderPage("en", { error: "email_not_verified" });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "Confirm your email address first. You will find the link in your inbox.",
    );
  });

  it("shows the not-allowed text with the provider label", async () => {
    await renderPage("en", {
      error: "SOCIAL_SIGN_IN_NOT_ALLOWED",
      provider: "github",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "This account cannot sign in with GitHub. Sign in with your password.",
    );
  });

  it("shows the missing-email text with the provider label", async () => {
    await renderPage("en", { error: "email_not_found", provider: "google" });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "Google did not share an email address. Allow access to your email address and try again.",
    );
  });

  it("still renders the sign-in form next to the error", async () => {
    await renderPage("en", { error: "weird" });

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });
});
