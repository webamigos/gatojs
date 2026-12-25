import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import mcpEn from "@/features/mcp/i18n/en.json";
import mcpPl from "@/features/mcp/i18n/pl.json";
import { TestIntlProvider } from "@/test/intl";

const { mockChoose, mockContinue, mockNavigate } = vi.hoisted(() => ({
  mockChoose: vi.fn(),
  mockContinue: vi.fn(),
  mockNavigate: vi.fn(),
}));

vi.mock("@/features/mcp/services/commands/choose-organization-command", () => ({
  chooseOrganizationCommand: mockChoose,
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { oauth2: { continue: mockContinue } },
}));
vi.mock("@/i18n/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/routing")>()),
  useRouter: () => ({
    push: mockNavigate,
    replace: mockNavigate,
    refresh: mockNavigate,
    prefetch: vi.fn(),
  }),
}));

const NOT_ALLOWED = {
  en: "You cannot connect AI apps in this organization.",
  pl: "Nie możesz łączyć aplikacji AI w tej organizacji.",
};
const EXPIRED = {
  en: "This link has expired or is not valid. Start again from your AI app.",
  pl: "Ten link wygasł lub jest nieprawidłowy. Zacznij ponownie w swojej aplikacji AI.",
};
const ORGANIZATIONS = [
  { id: "org-a", name: "Alfa", mayConnect: true },
  { id: "org-b", name: "Beta", mayConnect: true },
];
const WITH_A_CLOSED_ONE = [
  { id: "org-a", name: "Alfa", mayConnect: true },
  { id: "org-c", name: "Celta", mayConnect: false },
  { id: "org-b", name: "Beta", mayConnect: true },
];
const NO_PERMISSION_HERE = {
  en: "You don't have permission to connect AI apps here.",
  pl: "Nie masz uprawnień do łączenia aplikacji AI w tej organizacji.",
};

function itemOf(name: string): HTMLElement {
  const item = screen
    .getAllByRole("listitem")
    .find(({ textContent }) => textContent?.includes(name));
  if (item === undefined) {
    throw new Error(`no organization ${name} in the list`);
  }
  return item;
}

function isUsable(button: HTMLElement): boolean {
  return (
    !button.hasAttribute("disabled") &&
    button.getAttribute("aria-disabled") !== "true"
  );
}

async function renderPicker(
  locale: "en" | "pl" = "en",
  {
    organizations = ORGANIZATIONS,
    clientName = "Claude",
  }: {
    organizations?: typeof ORGANIZATIONS;
    clientName?: string | null;
  } = {},
) {
  const { OrganizationPicker } =
    await import("@/features/mcp/components/organization-picker");
  render(
    <TestIntlProvider
      locale={locale}
      messages={
        locale === "en" ? { ...coreEn, mcp: mcpEn } : { ...corePl, mcp: mcpPl }
      }
    >
      <OrganizationPicker
        clientName={clientName}
        organizations={organizations}
        oauthQuery="client_id=client-1&sig=abc"
      />
    </TestIntlProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  mockChoose.mockResolvedValue({ success: true });
  mockContinue.mockResolvedValue({
    data: { redirect: true, url: "/oauth/consent?client_id=client-1" },
    error: null,
  });
});

describe("the organization picker", () => {
  it.each([
    ["en", "Choose an organization"],
    ["pl", "Wybierz organizację"],
  ] as const)(
    "asks in %s and offers each organization",
    async (locale, title) => {
      await renderPicker(locale);

      expect(screen.getByText(title)).toBeInTheDocument();
      expect(
        screen.getAllByRole("button").map(({ textContent }) => textContent),
      ).toEqual(["Alfa", "Beta"]);
    },
  );

  it.each(["en", "pl"] as const)(
    "names in %s the app that asks, with tags as text",
    async (locale) => {
      await renderPicker(locale, { clientName: "<b>Acme</b>" });

      expect(document.body).toHaveTextContent("<b>Acme</b>");
      expect(document.querySelector("b")).toBeNull();
    },
  );

  it.each([
    ["en", /app without a name/i],
    ["pl", /aplikacj\S* bez nazwy/i],
  ] as const)(
    "says in %s that the app that asks has no name",
    async (locale, text) => {
      await renderPicker(locale, { clientName: null });

      expect(document.body).toHaveTextContent(text);
      expect(document.body).not.toHaveTextContent(/null|undefined/);
    },
  );

  it.each(["en", "pl"] as const)(
    "says in %s why an organization cannot be chosen, only next to that one",
    async (locale) => {
      await renderPicker(locale, { organizations: WITH_A_CLOSED_ONE });

      expect(itemOf("Celta")).toHaveTextContent(NO_PERMISSION_HERE[locale]);
      expect(itemOf("Alfa")).not.toHaveTextContent(NO_PERMISSION_HERE[locale]);
      expect(itemOf("Beta")).not.toHaveTextContent(NO_PERMISSION_HERE[locale]);
      const [alfa, celta, beta] = screen.getAllByRole("button").map(isUsable);
      expect({ alfa, celta, beta }).toEqual({
        alfa: true,
        celta: false,
        beta: true,
      });
    },
  );

  it("sends nothing for an organization that cannot be chosen, and still takes another", async () => {
    const user = await renderPicker("en", { organizations: WITH_A_CLOSED_ONE });
    const closed = within(itemOf("Celta")).getByRole("button");

    await user.click(closed);
    closed.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(mockChoose).not.toHaveBeenCalled();
    await user.click(within(itemOf("Beta")).getByRole("button"));
    await waitFor(() => expect(mockContinue).toHaveBeenCalledTimes(1));
    expect(mockChoose.mock.calls).toEqual([
      [{ oauthQuery: "client_id=client-1&sig=abc", organizationId: "org-b" }],
    ]);
  });

  it("keeps an organization closed after another choice was refused", async () => {
    mockChoose.mockResolvedValueOnce({
      success: false,
      code: "mcp.connect-not-allowed",
      error: NOT_ALLOWED.en,
    });
    const user = await renderPicker("en", { organizations: WITH_A_CLOSED_ONE });

    await user.click(within(itemOf("Beta")).getByRole("button"));

    await screen.findByRole("alert");
    expect(screen.getAllByRole("button").map(isUsable)).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("stores the choice with the signed link, then goes on", async () => {
    const user = await renderPicker();

    await user.click(screen.getByRole("button", { name: "Beta" }));

    await waitFor(() => expect(mockContinue).toHaveBeenCalled());
    expect(mockChoose.mock.calls).toEqual([
      [{ oauthQuery: "client_id=client-1&sig=abc", organizationId: "org-b" }],
    ]);
    expect(mockContinue.mock.calls).toEqual([[{ postLogin: true }]]);
    expect(mockChoose.mock.invocationCallOrder[0]).toBeLessThan(
      mockContinue.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it("leaves the navigation to the auth client and stays locked", async () => {
    const user = await renderPicker();

    await user.click(screen.getByRole("button", { name: "Alfa" }));
    await waitFor(() => expect(mockContinue).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Beta" }));

    expect(mockChoose).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Alfa" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Beta" })).toBeDisabled();
  });

  it("is locked while the choice is being stored", async () => {
    mockChoose.mockReturnValue(new Promise(() => undefined));
    const user = await renderPicker();

    await user.click(screen.getByRole("button", { name: "Alfa" }));
    await user.click(screen.getByRole("button", { name: "Alfa" }));

    expect(mockChoose).toHaveBeenCalledTimes(1);
    expect(mockContinue).not.toHaveBeenCalled();
  });

  it.each(["en", "pl"] as const)(
    "shows in %s why a choice was refused, does not go on and lets the user choose again",
    async (locale) => {
      mockChoose.mockResolvedValueOnce({
        success: false,
        code: "mcp.connect-not-allowed",
        error: NOT_ALLOWED[locale],
      });
      const user = await renderPicker(locale);

      await user.click(screen.getByRole("button", { name: "Beta" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        NOT_ALLOWED[locale],
      );
      expect(mockContinue).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Alfa" }));
      await waitFor(() => expect(mockContinue).toHaveBeenCalledTimes(1));
    },
  );

  it.each(["en", "pl"] as const)(
    "says in %s that the link expired when going on is refused",
    async (locale) => {
      mockContinue.mockResolvedValue({
        data: null,
        error: { status: 400, error: "invalid_signature" },
      });
      const user = await renderPicker(locale);

      await user.click(screen.getByRole("button", { name: "Alfa" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        EXPIRED[locale],
      );
    },
  );

  it.each([
    ["the action", () => mockChoose.mockRejectedValue(new Error("offline"))],
    ["going on", () => mockContinue.mockRejectedValue(new Error("offline"))],
  ])("asks to try again when %s cannot be reached", async (_label, fail) => {
    fail();
    const user = await renderPicker();

    await user.click(screen.getByRole("button", { name: "Alfa" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Connection error. Please try again.",
    );
    expect(screen.getByRole("button", { name: "Alfa" })).toBeEnabled();
  });
});
