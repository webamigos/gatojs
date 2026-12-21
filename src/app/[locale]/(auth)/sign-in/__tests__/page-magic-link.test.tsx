import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";

const { gatoConfig, mockSignInMagicLink, toastSpies } = vi.hoisted(() => ({
  gatoConfig: { auth: {} } as { auth: Record<string, unknown> },
  mockSignInMagicLink: vi.fn(),
  toastSpies: { error: vi.fn(), success: vi.fn() },
}));

vi.mock("sonner", () => ({ toast: toastSpies }));
vi.mock("@/modules.generated", () => ({ moduleSlots: [] }));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));
vi.mock("@/gato.config", () => ({ default: gatoConfig }));
vi.mock("@/env", () => ({
  env: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: false },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: vi.fn(), social: vi.fn(), magicLink: mockSignInMagicLink },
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

describe("sign-in page magic link setting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gatoConfig.auth = {};
    mockSignInMagicLink.mockResolvedValue({ data: { status: true } });
  });

  it("shows no sign-in link button when auth.magicLink is absent", async () => {
    await renderPage("en", {});

    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Email me a sign-in link" }),
    ).not.toBeInTheDocument();
  });

  it("shows no sign-in link button when auth.magicLink is false", async () => {
    gatoConfig.auth = { magicLink: false };

    await renderPage("en", {});

    expect(
      screen.queryByRole("button", { name: "Email me a sign-in link" }),
    ).not.toBeInTheDocument();
  });

  it("shows the sign-in link button when auth.magicLink is true", async () => {
    gatoConfig.auth = { magicLink: true };

    await renderPage("en", {});

    expect(
      screen.getByRole("button", { name: "Email me a sign-in link" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("shows the Polish sign-in link button on the default locale", async () => {
    gatoConfig.auth = { magicLink: true };

    await renderPage("pl", {});

    expect(
      screen.getByRole("button", { name: "Wyślij mi link do logowania" }),
    ).toBeInTheDocument();
  });

  it("passes the configured lifetime and the next path to the card", async () => {
    gatoConfig.auth = { magicLink: { expiresInMinutes: 30 } };
    const user = userEvent.setup();
    await renderPage("en", { next: "/settings" });

    await user.type(screen.getByLabelText("Email"), "jan@example.com");
    await user.click(
      screen.getByRole("button", { name: "Email me a sign-in link" }),
    );

    expect(
      await screen.findByText(
        "If jan@example.com can sign in here, a link is on its way. It works for 30 minutes.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalledTimes(1));
    expect(mockSignInMagicLink).toHaveBeenCalledWith({
      email: "jan@example.com",
      callbackURL: "/settings",
    });
  });

  it("shows no toast for the magic-link marker without an error", async () => {
    gatoConfig.auth = { magicLink: true };

    await renderPage("en", { method: "magic-link" });

    expect(toastSpies.error).not.toHaveBeenCalled();
    expect(toastSpies.success).not.toHaveBeenCalled();
  });
});
