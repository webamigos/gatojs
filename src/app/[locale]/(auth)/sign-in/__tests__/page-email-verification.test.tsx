import { render, waitFor } from "@testing-library/react";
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
  default: { auth: { emailVerification: "required" } },
}));
vi.mock("@/env", () => ({
  env: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: true },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: vi.fn(), social: vi.fn() },
    sendVerificationEmail: vi.fn(),
  },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SignInPage from "../page";

const CONFIRMED_EN = "Email address confirmed. You can sign in now.";
const CONFIRMED_PL = "Adres e-mail potwierdzony. Możesz się zalogować.";
const LINK_INVALID_EN =
  "The confirmation link is invalid or has expired. Sign in to get a new one.";
const LINK_INVALID_PL =
  "Link potwierdzający jest nieprawidłowy albo wygasł. Zaloguj się, aby dostać nowy.";
const NOT_VERIFIED_PL =
  "Najpierw potwierdź adres e-mail. Link znajdziesz w swojej skrzynce.";
const GENERIC_EN =
  "Could not sign in with the external provider. Try again or use your password.";

async function renderPage(
  locale: "en" | "pl",
  searchParams: Record<string, string | string[]>,
) {
  const page = await SignInPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(searchParams),
  } as Parameters<typeof SignInPage>[0]);
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      {page}
    </TestIntlProvider>,
  );
}

function shownText(): string {
  return [
    document.body.textContent ?? "",
    ...Object.values(toastSpies).flatMap((spy) =>
      spy.mock.calls.map((call) => String(call[0])),
    ),
  ].join("\n");
}

describe("sign-in page after the verification link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("verified=1 shows the confirmed notice in English", async () => {
    await renderPage("en", { verified: "1" });

    await waitFor(() => expect(shownText()).toContain(CONFIRMED_EN));
    expect(toastSpies.error).not.toHaveBeenCalled();
  });

  it("verified=1 shows the confirmed notice in Polish", async () => {
    await renderPage("pl", { verified: "1" });

    await waitFor(() => expect(shownText()).toContain(CONFIRMED_PL));
  });

  it("without verified shows no confirmed notice", async () => {
    await renderPage("en", {});

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shownText()).not.toContain(CONFIRMED_EN);
  });

  it("an expired link shows the invalid-link text instead of the confirmed notice", async () => {
    await renderPage("en", { verified: "1", error: "TOKEN_EXPIRED" });

    await waitFor(() => expect(shownText()).toContain(LINK_INVALID_EN));
    expect(shownText()).not.toContain(CONFIRMED_EN);
    expect(shownText()).not.toContain(GENERIC_EN);
  });

  it("a tampered link shows the invalid-link text in Polish", async () => {
    await renderPage("pl", { verified: "1", error: "INVALID_TOKEN" });

    await waitFor(() => expect(shownText()).toContain(LINK_INVALID_PL));
    expect(shownText()).not.toContain(CONFIRMED_PL);
  });

  it("the provider email_not_verified error shows the confirm-email text in Polish", async () => {
    await renderPage("pl", { error: "email_not_verified" });

    await waitFor(() => expect(shownText()).toContain(NOT_VERIFIED_PL));
  });
});
