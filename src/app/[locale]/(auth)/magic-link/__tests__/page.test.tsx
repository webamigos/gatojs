import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";

const { mockEmailForToken, request } = vi.hoisted(() => ({
  mockEmailForToken: vi.fn(),
  request: { locale: "en" as "en" | "pl" },
}));

vi.mock("@/shared/lib/auth/magic-link-preview", () => ({
  magicLinkEmailForToken: mockEmailForToken,
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const en = {
    ...(await import("@/app/messages/en.json")).default,
    auth: (await import("@/features/auth/i18n/en.json")).default,
  };
  const pl = {
    ...(await import("@/app/messages/pl.json")).default,
    auth: (await import("@/features/auth/i18n/pl.json")).default,
  };
  function translator(
    input?: string | { locale?: string; namespace?: string },
  ) {
    const namespace = typeof input === "string" ? input : input?.namespace;
    const locale =
      typeof input === "object" && input.locale ? input.locale : request.locale;
    return createTranslator({
      locale,
      messages: locale === "en" ? en : pl,
      namespace: namespace as never,
    });
  }
  return {
    setRequestLocale: vi.fn(),
    getLocale: vi.fn(async () => request.locale),
    getTranslations: vi.fn(async (input?: string) => translator(input)),
  };
});

import MagicLinkPage, { metadata } from "../page";

const VERIFY_URL_EN =
  "/api/auth/magic-link/verify?token=abc&callbackURL=%2Fen%2Fsettings&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link%26next%3D%252Fsettings";
const INVALID_EN =
  "This sign-in link has expired or was already used. Request a new one.";
const INVALID_PL =
  "Ten link do logowania wygasł albo został już użyty. Poproś o nowy.";

const mockAssign = vi.fn();
const mockFetch = vi.fn();

function answerJanForAbc() {
  mockEmailForToken.mockImplementation(async (token: string, now: unknown) => {
    const isNow =
      now instanceof Date && Math.abs(now.getTime() - Date.now()) < 60_000;
    return token === "abc" && isNow ? "jan@example.com" : null;
  });
}

async function renderPage(
  locale: "en" | "pl",
  searchParams: Record<string, string | string[]>,
) {
  request.locale = locale;
  const page = await MagicLinkPage({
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

describe("magic link landing page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    answerJanForAbc();
    vi.stubGlobal("location", { ...window.location, assign: mockAssign });
    vi.stubGlobal("fetch", mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("names the account before signing in", async () => {
    await renderPage("en", { token: "abc", next: "/settings" });

    expect(screen.getByText("Finish signing in")).toBeInTheDocument();
    expect(
      screen.getByText(
        "This link signs you in as jan@example.com. If this is not your account, do not continue.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Continue as jan@example.com" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "This is not me" }),
    ).toHaveAttribute("href", "/en/sign-in");
  });

  it("does not put the verify url or the token into the html", async () => {
    await renderPage("en", { token: "abc", next: "/settings" });

    expect(document.body.innerHTML).not.toContain("/magic-link/verify");
    expect(document.body.innerHTML).not.toContain("token=");
    for (const link of screen.queryAllByRole("link")) {
      expect(link.getAttribute("href") ?? "").not.toContain("abc");
    }
  });

  it("never renders the token as text", async () => {
    mockEmailForToken.mockImplementation(async (token: string) =>
      token === "TokenValueXyzQwerty" ? "jan@example.com" : null,
    );

    await renderPage("en", { token: "TokenValueXyzQwerty", next: "/settings" });

    expect(
      screen.getByRole("button", { name: "Continue as jan@example.com" }),
    ).toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("TokenValueXyzQwerty");
  });

  it("navigates to the verify url only when Continue is clicked", async () => {
    const user = userEvent.setup();
    await renderPage("en", { token: "abc", next: "/settings" });

    expect(mockAssign).not.toHaveBeenCalled();
    await user.click(
      screen.getByRole("button", { name: "Continue as jan@example.com" }),
    );

    expect(mockAssign).toHaveBeenCalledTimes(1);
    expect(mockAssign).toHaveBeenCalledWith(VERIFY_URL_EN);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("re-checks next before building the verify url", async () => {
    const user = userEvent.setup();
    await renderPage("en", { token: "abc", next: "//evil.com" });

    await user.click(
      screen.getByRole("button", { name: "Continue as jan@example.com" }),
    );

    expect(mockAssign).toHaveBeenCalledWith(
      "/api/auth/magic-link/verify?token=abc&callbackURL=%2Fen%2Fdashboard&newUserCallbackURL=%2Fen%2Fdashboard&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link",
    );
  });

  it("uses the home path when the link has no next", async () => {
    const user = userEvent.setup();
    await renderPage("pl", { token: "abc" });

    await user.click(
      screen.getByRole("button", { name: "Kontynuuj jako jan@example.com" }),
    );

    expect(mockAssign).toHaveBeenCalledWith(
      "/api/auth/magic-link/verify?token=abc&callbackURL=%2Fdashboard&newUserCallbackURL=%2Fdashboard&errorCallbackURL=%2Fsign-in%3Fmethod%3Dmagic-link",
    );
  });

  it("touches nothing when This is not me is clicked", async () => {
    const user = userEvent.setup();
    await renderPage("en", { token: "abc", next: "/settings" });

    await user.click(screen.getByRole("link", { name: "This is not me" }));

    expect(mockAssign).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("shows the invalid-link text without a token", async () => {
    await renderPage("en", {});

    expect(screen.getByText(INVALID_EN)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute("href", "/en/sign-in");
    expect(
      screen.queryByRole("button", { name: /Continue as/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Finish signing in")).not.toBeInTheDocument();
  });

  it.each([
    ["no token", {}],
    ["an empty token", { token: "" }],
    ["a token that reads as none", { token: "used-or-unknown" }],
  ])(
    "heads the invalid-link text with a title for %s",
    async (_label, searchParams) => {
      await renderPage("en", searchParams);

      const title = screen.getByText("This link no longer works");
      const text = screen.getByText(INVALID_EN);
      expect(
        title.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it("shows no invalid-link title for a usable token", async () => {
    await renderPage("en", { token: "abc" });

    expect(
      screen.queryByText("This link no longer works"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(INVALID_EN)).not.toBeInTheDocument();
  });

  it("shows the invalid-link text and no email for a token that reads as none", async () => {
    await renderPage("en", { token: "used-or-unknown", next: "/settings" });

    expect(screen.getByText(INVALID_EN)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute("href", "/en/sign-in");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain("@");
    expect(document.body.innerHTML).not.toContain("/magic-link/verify");
  });

  it("shows the Polish invalid-link text with a link to the default-locale sign-in", async () => {
    await renderPage("pl", {});

    expect(screen.getByText("Ten link już nie działa")).toBeInTheDocument();
    expect(screen.getByText(INVALID_PL)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Wróć do logowania" }),
    ).toHaveAttribute("href", "/sign-in");
  });

  it("shows the Polish continue texts and a default-locale not-me link", async () => {
    await renderPage("pl", { token: "abc", next: "/settings" });

    expect(screen.getByText("Dokończ logowanie")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Ten link zaloguje Cię jako jan@example.com. Jeśli to nie Twoje konto, nie kontynuuj.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "To nie ja" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });

  it("asks the browser to send no referrer", () => {
    expect(metadata.referrer).toBe("no-referrer");
  });
});
