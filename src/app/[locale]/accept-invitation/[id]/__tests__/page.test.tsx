import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

const {
  mockGetSession,
  mockAcceptInvitation,
  mockSetActiveOrganization,
  mockRedirect,
} = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockAcceptInvitation: vi.fn(),
  mockSetActiveOrganization: vi.fn(),
  mockRedirect: vi.fn(),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ cookie: "session=abc" })),
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: vi.fn(),
  getTranslations: vi.fn(async () => (key: string) => key),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: {
      getSession: mockGetSession,
      acceptInvitation: mockAcceptInvitation,
      setActiveOrganization: mockSetActiveOrganization,
    },
  },
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/i18n/routing", () => ({
  redirect: mockRedirect,
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string | { pathname: string; query?: Record<string, string> };
    children: React.ReactNode;
  }) => (
    <a
      href={
        typeof href === "string"
          ? href
          : `${href.pathname}?${new URLSearchParams(href.query).toString()}`
      }
      {...rest}
    >
      {children}
    </a>
  ),
}));
vi.mock("@/features/organizations/components/accept-invitation-button", () => ({
  AcceptInvitationButton: ({ invitationId }: { invitationId: string }) => (
    <button type="button" data-invitation-id={invitationId}>
      accept-button
    </button>
  ),
}));

import AcceptInvitationPage from "../page";

async function renderPage(id: string) {
  const page = await AcceptInvitationPage({
    params: Promise.resolve({ locale: "pl", id }),
  });
  return render(
    <NextIntlClientProvider locale="pl" messages={{}}>
      {page}
    </NextIntlClientProvider>,
  );
}

function linkHref(namePattern: RegExp): string | null {
  return screen.getByRole("link", { name: namePattern }).getAttribute("href");
}

describe("accept-invitation page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAcceptInvitation.mockResolvedValue({
      invitation: { id: "inv-1", organizationId: "org-1" },
    });
    mockSetActiveOrganization.mockResolvedValue({ id: "org-1" });
  });

  describe("signed out", () => {
    beforeEach(() => {
      mockGetSession.mockResolvedValue(null);
    });

    it("renders the card title and description", async () => {
      await renderPage("inv-1");

      expect(screen.getByText(/accept-title/)).toBeInTheDocument();
      expect(screen.getByText(/accept-description/)).toBeInTheDocument();
    });

    it("links sign in back to the invitation through the next parameter", async () => {
      await renderPage("inv-1");

      expect(linkHref(/accept-sign-in/)).toBe(
        "/sign-in?next=%2Faccept-invitation%2Finv-1",
      );
    });

    it("keeps the invitation id on the sign-up link", async () => {
      await renderPage("inv-1");

      const href = linkHref(/accept-sign-up/);
      expect(href).toMatch(/^\/sign-up\?/);
      expect(href).toContain("invitationId=inv-1");
    });

    it("encodes an id with special characters inside next", async () => {
      await renderPage("a/b?c");

      expect(linkHref(/accept-sign-in/)).toBe(
        "/sign-in?next=%2Faccept-invitation%2Fa%252Fb%253Fc",
      );
    });

    it("does not render the accept button", async () => {
      await renderPage("inv-1");

      expect(screen.queryByText("accept-button")).toBeNull();
    });

    it("never accepts the invitation or sets the active organization", async () => {
      await renderPage("inv-1");

      expect(mockAcceptInvitation).not.toHaveBeenCalled();
      expect(mockSetActiveOrganization).not.toHaveBeenCalled();
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it("treats a session object without a user as signed out", async () => {
      mockGetSession.mockResolvedValue({ user: null, session: null });

      await renderPage("inv-1");

      expect(linkHref(/accept-sign-in/)).toBe(
        "/sign-in?next=%2Faccept-invitation%2Finv-1",
      );
      expect(mockAcceptInvitation).not.toHaveBeenCalled();
    });
  });

  describe("signed in", () => {
    beforeEach(() => {
      mockGetSession.mockResolvedValue({
        user: { id: "user-1", email: "invitee@example.com" },
        session: { id: "session-1" },
      });
    });

    it("renders the confirmation text and the button for the invitation", async () => {
      await renderPage("inv-1");

      expect(screen.getByText(/accept-title/)).toBeInTheDocument();
      expect(
        screen.getByText(/accept-confirm-description/),
      ).toBeInTheDocument();
      expect(screen.getByText("accept-button")).toHaveAttribute(
        "data-invitation-id",
        "inv-1",
      );
    });

    it("does not render the sign-in or sign-up links", async () => {
      await renderPage("inv-1");

      expect(screen.queryByRole("link", { name: /accept-sign-in/ })).toBeNull();
      expect(screen.queryByRole("link", { name: /accept-sign-up/ })).toBeNull();
    });

    it.each(["inv-1", "a/b?c", "../x", "x".repeat(128), "inv 1"])(
      "never accepts the invitation or sets the active organization while rendering id %j",
      async (id) => {
        await renderPage(id);

        expect(mockAcceptInvitation).not.toHaveBeenCalled();
        expect(mockSetActiveOrganization).not.toHaveBeenCalled();
        expect(mockRedirect).not.toHaveBeenCalled();
        expect(screen.getByText("accept-button")).toHaveAttribute(
          "data-invitation-id",
          id,
        );
      },
    );

    it("does not render the removed error card", async () => {
      await renderPage("inv-1");

      expect(screen.queryByText(/accept-error/)).toBeNull();
      expect(screen.queryByText(/accept-back-to-app/)).toBeNull();
    });
  });
});
