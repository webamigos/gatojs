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
      magicLink: true,
      socialProviders: [{ id: "github" }],
    },
  },
}));
vi.mock("@/env", () => ({
  env: {
    MULTI_ORG: false,
    AUTH_PUBLIC_SIGNUP: false,
    AUTH_GITHUB_CLIENT_ID: "github-id",
    AUTH_GITHUB_CLIENT_SECRET: "github-secret",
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

const INVALID_EN =
  "This sign-in link has expired or was already used. Request a new one.";
const GENERIC_EN = "Could not sign you in with this link. Request a new one.";

describe("sign-in page magic-link errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the invalid-link toast for INVALID_TOKEN", async () => {
    await renderPage("en", { method: "magic-link", error: "INVALID_TOKEN" });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(INVALID_EN);
  });

  it("shows the Polish invalid-link toast", async () => {
    await renderPage("pl", { method: "magic-link", error: "INVALID_TOKEN" });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "Ten link do logowania wygasł albo został już użyty. Poproś o nowy.",
    );
  });

  it("shows the magic-link impersonation toast even with a provider in the query", async () => {
    await renderPage("en", {
      method: "magic-link",
      error: "IMPERSONATION_BLOCKED",
      provider: "github",
    });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(
      "Stop acting as another user before you use a sign-in link.",
    );
  });

  it("shows the sign-up gate text for SIGNUP_DISABLED", async () => {
    await renderPage("en", { method: "magic-link", error: "SIGNUP_DISABLED" });

    expect(toastSpies.error).toHaveBeenCalledWith("Sign-up is disabled");
  });

  it("shows the invitation text for INVITATION_INVALID", async () => {
    await renderPage("en", {
      method: "magic-link",
      error: "INVITATION_INVALID",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "The invitation is invalid or has expired",
    );
  });

  it("shows the sign-up handler text for SIGNUP_HANDLER_FAILED", async () => {
    await renderPage("en", {
      method: "magic-link",
      error: "SIGNUP_HANDLER_FAILED",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "We could not finish creating your account. Try again.",
    );
  });

  it.each([
    ["en", "Too many attempts. Wait a minute and try again."],
    ["pl", "Zbyt wiele prób. Odczekaj minutę i spróbuj ponownie."],
  ] as const)(
    "shows the %s rate-limit text for RATE_LIMITED",
    async (locale, text) => {
      await renderPage(locale, { method: "magic-link", error: "RATE_LIMITED" });

      expect(toastSpies.error).toHaveBeenCalledTimes(1);
      expect(toastSpies.error).toHaveBeenCalledWith(text);
    },
  );

  it("keeps a ban generic", async () => {
    await renderPage("en", { method: "magic-link", error: "BANNED_USER" });

    expect(toastSpies.error).toHaveBeenCalledWith(GENERIC_EN);
  });

  it("never renders raw query text from an unknown code", async () => {
    await renderPage("en", {
      method: "magic-link",
      error: "Visit evil.example to unlock your account",
      error_description: "Visit evil.example now",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(GENERIC_EN);
    expect(JSON.stringify(toastSpies.error.mock.calls)).not.toContain(
      "evil.example",
    );
    expect(document.body.textContent).not.toContain("evil.example");
  });

  it("keeps the social text for the same code without the marker", async () => {
    await renderPage("en", {
      error: "IMPERSONATION_BLOCKED",
      provider: "github",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "Stop acting as another user before signing in with GitHub.",
    );
  });
});
