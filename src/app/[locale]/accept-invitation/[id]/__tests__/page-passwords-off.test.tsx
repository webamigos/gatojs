import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";

const INV_A = "11111111-1111-4111-8111-111111111111";
const LINK_VALUE =
  "11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk";
const OLD_LINK_TEXT =
  "This link is from an older version and cannot create an account. Ask the person who invited you for a new invitation.";

const { state } = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown> },
}));

vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const organizations = (await import("@/features/organizations/i18n/en.json"))
    .default;
  return {
    setRequestLocale: vi.fn(),
    getTranslations: vi.fn(async () =>
      createTranslator({
        locale: "en",
        messages: { organizations },
        namespace: "organizations",
      }),
    ),
  };
});
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: vi.fn(async () => null) } },
}));
vi.mock("@/gato.config", () => ({
  get default() {
    return state.config;
  },
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return state.config;
  },
}));
vi.mock(
  "@/features/organizations/services/queries/get-joined-invitation-query",
  () => ({ hasJoinedByInvitation: vi.fn(async () => false) }),
);
vi.mock("@/features/organizations/components/accept-invitation-button", () => ({
  AcceptInvitationButton: () => null,
}));

import AcceptInvitationPage from "../page";

async function renderPage(locale: "en" | "pl", id: string) {
  const page = await AcceptInvitationPage({
    params: Promise.resolve({ locale, id }),
  });
  return render(
    <TestIntlProvider locale={locale} messages={coreEn}>
      {page}
    </TestIntlProvider>,
  );
}

function signUpHref() {
  return screen
    .getByRole("link", { name: "Create account" })
    .getAttribute("href");
}

describe("accept-invitation sign-up link", () => {
  beforeEach(() => {
    state.config = {};
  });

  describe("with passwords off", () => {
    beforeEach(() => {
      state.config = {
        auth: { magicLink: true, password: { enabled: false } },
      };
    });

    it("goes to sign-in with the invitation as next", async () => {
      await renderPage("en", INV_A);

      expect(signUpHref()).toBe(
        "/en/sign-in?next=%2Faccept-invitation%2F11111111-1111-4111-8111-111111111111",
      );
    });

    it("goes to sign-in with the link value as next", async () => {
      await renderPage("en", LINK_VALUE);

      expect(signUpHref()).toBe(
        "/en/sign-in?next=%2Faccept-invitation%2F11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
      );
    });

    it.each([INV_A, LINK_VALUE])(
      "shows no old link text for %s",
      async (id) => {
        await renderPage("en", id);

        expect(screen.queryByText(OLD_LINK_TEXT)).toBeNull();
      },
    );

    it("has no locale prefix on the default locale", async () => {
      await renderPage("pl", INV_A);

      expect(signUpHref()).toBe(
        "/sign-in?next=%2Faccept-invitation%2F11111111-1111-4111-8111-111111111111",
      );
    });

    it("encodes an id with special characters inside next", async () => {
      await renderPage("en", "a/b?c");

      expect(signUpHref()).toBe(
        "/en/sign-in?next=%2Faccept-invitation%2Fa%252Fb%253Fc",
      );
    });
  });

  it.each([
    ["the default config", {}],
    ["magic link on", { auth: { magicLink: true } }],
    [
      "password.enabled true",
      { auth: { magicLink: true, password: { enabled: true } } },
    ],
  ])("goes to sign-up with %s", async (_label, config) => {
    state.config = config;

    await renderPage("en", LINK_VALUE);

    expect(signUpHref()).toBe(
      "/en/sign-up?invitationId=11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
    );
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/en/sign-in?next=%2Faccept-invitation%2F11111111-1111-4111-8111-111111111111_kC70qL7cFIh1Kqhf1RbilgroltsN_kOuz2FS4ixEllk",
    );
    expect(screen.queryByText(OLD_LINK_TEXT)).toBeNull();
  });
  it("shows the old link text instead of a sign-up link for a bare id", async () => {
    await renderPage("en", INV_A);

    expect(screen.getByText(OLD_LINK_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create account" })).toBeNull();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/en/sign-in?next=%2Faccept-invitation%2F11111111-1111-4111-8111-111111111111",
    );
  });
});
