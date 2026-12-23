import { render } from "@testing-library/react";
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
      twoFactor: true,
      magicLink: true,
      socialProviders: [{ id: "google" }],
    },
  },
}));
vi.mock("@/env", () => ({
  env: {
    MULTI_ORG: false,
    AUTH_PUBLIC_SIGNUP: true,
    AUTH_GOOGLE_CLIENT_ID: "google-id",
    AUTH_GOOGLE_CLIENT_SECRET: "google-secret",
  },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: vi.fn(), social: vi.fn(), magicLink: vi.fn() },
  },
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

describe("sign-in page after a refused sign-in without a code", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    [
      "en",
      { method: "magic-link", error: "SECOND_FACTOR_REQUIRED" },
      "Sign in with your password and a code from your app.",
    ],
    [
      "en",
      { error: "SECOND_FACTOR_REQUIRED", provider: "google" },
      "Sign in with your password and a code from your app.",
    ],
    [
      "pl",
      { method: "magic-link", error: "SECOND_FACTOR_REQUIRED" },
      "Zaloguj się hasłem i kodem z aplikacji.",
    ],
    [
      "pl",
      { error: "SECOND_FACTOR_REQUIRED", provider: "google" },
      "Zaloguj się hasłem i kodem z aplikacji.",
    ],
  ] as const)("in %s with %j says %s", async (locale, query, text) => {
    await renderPage(locale, query);

    expect(toastSpies.error.mock.calls).toEqual([[text]]);
  });
});
