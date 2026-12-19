import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";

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
  default: { auth: { socialProviders: [{ id: "google" }] } },
}));
vi.mock("@/env", () => ({
  env: {
    MULTI_ORG: false,
    AUTH_PUBLIC_SIGNUP: false,
    AUTH_GOOGLE_CLIENT_ID: "google-id",
    AUTH_GOOGLE_CLIENT_SECRET: "google-secret",
  },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signUp: { email: vi.fn() }, signIn: { social: vi.fn() } },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SignUpPage from "../page";

const INV_A = "11111111-1111-4111-8111-111111111111";

async function renderPage(searchParams: Record<string, string | string[]>) {
  process.env.AUTH_GOOGLE_CLIENT_ID = "google-id";
  process.env.AUTH_GOOGLE_CLIENT_SECRET = "google-secret";
  const page = await SignUpPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve(searchParams),
  });
  return render(
    <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
      {page}
    </TestIntlProvider>,
  );
}

function noToastAtAll() {
  for (const spy of Object.values(toastSpies)) {
    expect(spy).not.toHaveBeenCalled();
  }
}

describe("sign-up page callback errors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the invite-only text for SIGNUP_DISABLED", async () => {
    await renderPage({
      invitationId: INV_A,
      error: "SIGNUP_DISABLED",
      provider: "google",
    });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith("Sign-up is disabled");
  });

  it("shows the account-not-linked text with the provider label", async () => {
    await renderPage({
      invitationId: INV_A,
      error: "account_not_linked",
      provider: "google",
    });

    expect(toastSpies.error).toHaveBeenCalledWith(
      "An account with this email already exists. Sign in with your password, then connect Google on your account page.",
    );
  });

  it("shows the generic text for an unknown code and never error_description", async () => {
    await renderPage({
      invitationId: INV_A,
      error: "weird",
      error_description: "<script>alert(1)</script>",
    });

    expect(toastSpies.error).toHaveBeenCalledTimes(1);
    expect(toastSpies.error).toHaveBeenCalledWith(
      "Could not sign in with the external provider. Try again or use your password.",
    );
    expect(document.body.innerHTML).not.toContain("alert(1)");
    expect(JSON.stringify(toastSpies.error.mock.calls)).not.toContain(
      "alert(1)",
    );
  });

  it("shows nothing for a cancelled consent", async () => {
    await renderPage({ invitationId: INV_A, error: "access_denied" });

    noToastAtAll();
  });

  it("shows nothing without an error", async () => {
    await renderPage({ invitationId: INV_A });

    noToastAtAll();
  });
});
