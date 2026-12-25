import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import mcpEn from "@/features/mcp/i18n/en.json";
import mcpPl from "@/features/mcp/i18n/pl.json";
import { TestIntlProvider } from "@/test/intl";

const { mockConsent, mockNavigate } = vi.hoisted(() => ({
  mockConsent: vi.fn(),
  mockNavigate: vi.fn(),
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { oauth2: { consent: mockConsent } },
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

const OWN_COMPUTER = {
  en: "This app runs on your computer. Connect only if you started it yourself.",
  pl: "Ta aplikacja działa na Twoim komputerze. Połącz ją tylko, jeśli to Ty ją uruchamiasz.",
};

const BACK_TO_CURSOR = {
  en: "Back to the Cursor app on this computer.",
  pl: "Z powrotem do aplikacji Cursor na tym komputerze.",
};

interface Options {
  locale?: "en" | "pl";
  clientName?: string | null;
  runsOnThisComputer?: boolean;
  desktopApp?: "Cursor" | null;
  redirectHost?: string;
}

async function renderForm({
  locale = "en",
  clientName = "Claude",
  runsOnThisComputer = false,
  desktopApp = null,
  redirectHost = "claude.ai",
}: Options = {}) {
  const details = {
    clientName,
    redirectHost,
    runsOnThisComputer,
    desktopApp,
    organization: { id: "org-a", name: "Alfa" },
    email: "anna@example.com",
  };
  const { ConsentForm } =
    await import("@/features/mcp/components/consent-form");
  render(
    <TestIntlProvider
      locale={locale}
      messages={
        locale === "en" ? { ...coreEn, mcp: mcpEn } : { ...corePl, mcp: mcpPl }
      }
    >
      <ConsentForm {...details} />
    </TestIntlProvider>,
  );
  return userEvent.setup();
}

function button(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function isUsable(element: HTMLElement): boolean {
  return (
    !element.hasAttribute("disabled") &&
    element.getAttribute("aria-disabled") !== "true"
  );
}

function spinnerOf(element: HTMLElement): Element | null {
  return element.querySelector(".animate-spin");
}

const CURSOR = {
  clientName: "Bank",
  desktopApp: "Cursor",
  redirectHost: "anysphere.cursor-mcp",
  runsOnThisComputer: true,
} as const;

const CONNECTED = {
  en: "Done. Go back to Cursor. You can close this page.",
  pl: "Gotowe. Wróć do aplikacji Cursor. Możesz zamknąć tę stronę.",
};

const ACCESS_TO_ALFA = {
  en: "Read data of Alfa",
  pl: "Odczyt danych organizacji Alfa",
};

const NOT_CONNECTED = {
  en: "Nothing was connected. You can close this page.",
  pl: "Nic nie połączono. Możesz zamknąć tę stronę.",
};

beforeEach(() => {
  mockConsent.mockResolvedValue({
    data: { redirect: true, url: "https://claude.ai/cb?code=x" },
    error: null,
  });
});

describe("the consent form", () => {
  it.each([
    [
      "en",
      'This app says its name is "Claude". Allow it only if you started this connection.',
      "Read data of Alfa",
      ["Allow", "Deny"],
    ],
    [
      "pl",
      "Ta aplikacja podaje nazwę „Claude”. Zezwól tylko, jeśli to Ty rozpoczynasz łączenie.",
      "Odczyt danych organizacji Alfa",
      ["Odmów", "Zezwól"],
    ],
  ] as const)(
    "says in %s who asks, where it sends the user back and what it may do",
    async (locale, claim, access, names) => {
      await renderForm({ locale });

      expect(document.body).toHaveTextContent(claim);
      expect(document.body).toHaveTextContent("claude.ai");
      expect(document.body).toHaveTextContent("anna@example.com");
      expect(document.body).toHaveTextContent(access);
      expect(document.body).not.toHaveTextContent(OWN_COMPUTER[locale]);
      expect(
        screen
          .getAllByRole("button")
          .map(({ textContent }) => textContent)
          .toSorted(),
      ).toEqual(names);
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
    },
  );

  it.each([
    ["en", "an app without a name"],
    ["pl", "aplikacja bez nazwy"],
  ] as const)("says in %s that the app has no name", async (locale, text) => {
    await renderForm({ locale, clientName: null });

    expect(document.body).toHaveTextContent(text);
    expect(document.body).toHaveTextContent("claude.ai");
  });

  it.each(["en", "pl"] as const)(
    "warns in %s about an app on the user's computer",
    async (locale) => {
      await renderForm({ locale, runsOnThisComputer: true });

      expect(screen.getByText(OWN_COMPUTER[locale])).toBeInTheDocument();
    },
  );

  it.each(["en", "pl"] as const)(
    "says in %s that a person goes back to the Cursor app, whatever the client calls itself",
    async (locale) => {
      await renderForm({
        locale,
        clientName: "Bank",
        desktopApp: "Cursor",
        redirectHost: "anysphere.cursor-mcp",
        runsOnThisComputer: true,
      });

      expect(screen.getByText(BACK_TO_CURSOR[locale])).toBeInTheDocument();
      expect(screen.getByText(OWN_COMPUTER[locale])).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent("anysphere.cursor-mcp");
    },
  );

  it("does not warn about the own computer only because the address is a desktop app", async () => {
    await renderForm({ desktopApp: "Cursor", runsOnThisComputer: false });

    expect(screen.getByText(BACK_TO_CURSOR.en)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(OWN_COMPUTER.en);
  });

  it.each([
    ["en", "Back to the app at claude.ai."],
    ["pl", "Z powrotem do aplikacji pod adresem claude.ai."],
  ] as const)(
    "names in %s the host for a client that only calls itself Cursor",
    async (locale, destination) => {
      await renderForm({ locale, clientName: "Cursor" });

      expect(screen.getByText(destination)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(BACK_TO_CURSOR[locale]);
    },
  );

  it("takes the app name in the destination from a parameter in both languages", () => {
    expect(mcpEn).toHaveProperty(
      "consent-host-desktop",
      "Back to the {app} app on this computer.",
    );
    expect(mcpPl).toHaveProperty(
      "consent-host-desktop",
      "Z powrotem do aplikacji {app} na tym komputerze.",
    );
  });

  it("shows a name with tags as text", async () => {
    await renderForm({ clientName: "<b>x</b>" });

    expect(document.body).toHaveTextContent('says its name is "<b>x</b>"');
    expect(document.querySelector("b")).toBeNull();
  });

  it("allows for the organization it shows", async () => {
    const user = await renderForm();

    await user.click(button("Allow"));

    await waitFor(() => expect(mockConsent).toHaveBeenCalled());
    expect(mockConsent.mock.calls).toEqual([
      [{ accept: true, organization_id: "org-a" }],
    ]);
  });

  it("denies", async () => {
    const user = await renderForm();

    await user.click(button("Deny"));

    await waitFor(() => expect(mockConsent).toHaveBeenCalled());
    expect(mockConsent.mock.calls).toEqual([[{ accept: false }]]);
  });

  it("sends one answer and leaves the navigation to the auth client", async () => {
    const user = await renderForm();

    await user.click(button("Allow"));
    await waitFor(() => expect(mockConsent).toHaveBeenCalled());
    await user.click(button("Allow"));
    await user.click(button("Deny"));

    expect(mockConsent).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(isUsable(button("Allow"))).toBe(false);
    expect(isUsable(button("Deny"))).toBe(false);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it.each([
    [
      "en",
      "Allow",
      { status: 403, code: "MCP_CONNECT_REFUSED" },
      "You cannot connect AI apps in this organization.",
    ],
    [
      "pl",
      "Zezwól",
      { status: 403, code: "MCP_CONNECT_REFUSED" },
      "Nie możesz łączyć aplikacji AI w tej organizacji.",
    ],
    [
      "en",
      "Allow",
      { status: 400, error: "invalid_signature" },
      "This link has expired or is not valid. Start again from your AI app.",
    ],
    [
      "pl",
      "Zezwól",
      { status: 400, error: "invalid_signature" },
      "Ten link wygasł lub jest nieprawidłowy. Zacznij ponownie w swojej aplikacji AI.",
    ],
    [
      "en",
      "Allow",
      { status: 403, code: "MCP_CONNECT_EXPIRED" },
      "This link has expired or is not valid. Start again from your AI app.",
    ],
    [
      "pl",
      "Zezwól",
      { status: 403, code: "MCP_CONNECT_EXPIRED" },
      "Ten link wygasł lub jest nieprawidłowy. Zacznij ponownie w swojej aplikacji AI.",
    ],
    [
      "en",
      "Allow",
      { status: 403, code: "IMPERSONATION_BLOCKED" },
      "Connecting AI apps is not available while you act as another user.",
    ],
    [
      "pl",
      "Zezwól",
      { status: 403, code: "IMPERSONATION_BLOCKED" },
      "Łączenie aplikacji AI jest niedostępne, gdy działasz jako inny użytkownik.",
    ],
    ["en", "Allow", { status: 500 }, "Connection error. Please try again."],
  ] as const)(
    "explains in %s after %s the answer %j",
    async (locale, name, error, text) => {
      mockConsent.mockResolvedValue({ data: null, error });
      const user = await renderForm({ locale });

      await user.click(button(name));

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
    },
  );

  it("can be sent again after a lost connection", async () => {
    mockConsent.mockRejectedValueOnce(new Error("offline"));
    const user = await renderForm();

    await user.click(button("Allow"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Connection error. Please try again.",
    );
    await user.click(button("Allow"));
    await waitFor(() => expect(mockConsent).toHaveBeenCalledTimes(2));
  });
});

describe("Allow while the answer is on its way", () => {
  // WHY: jsdom keeps the focus on a natively disabled button, browsers drop it.
  it("shows a spinner and stays focusable, and both buttons are locked", async () => {
    mockConsent.mockReturnValue(new Promise(() => undefined));
    const user = await renderForm();
    expect(spinnerOf(button("Allow"))).toBeNull();

    await user.click(button("Allow"));
    await user.click(button("Allow"));
    await user.click(button("Deny"));

    expect(spinnerOf(button("Allow"))).toHaveAttribute("aria-hidden", "true");
    expect(button("Allow")).toHaveAttribute("aria-disabled", "true");
    expect(button("Allow")).not.toHaveAttribute("disabled");
    expect(button("Allow")).toHaveFocus();
    expect(isUsable(button("Deny"))).toBe(false);
    expect(mockConsent).toHaveBeenCalledTimes(1);
  });

  it("shows no spinner when Deny was pressed", async () => {
    mockConsent.mockReturnValue(new Promise(() => undefined));
    const user = await renderForm();

    await user.click(button("Deny"));

    expect(isUsable(button("Allow"))).toBe(false);
    expect(spinnerOf(button("Allow"))).toBeNull();
  });

  it("has no spinner any more after a refusal", async () => {
    mockConsent.mockResolvedValue({ data: null, error: { status: 500 } });
    const user = await renderForm();

    await user.click(button("Allow"));

    await screen.findByRole("alert");
    expect(spinnerOf(button("Allow"))).toBeNull();
    expect(isUsable(button("Allow"))).toBe(true);
    expect(isUsable(button("Deny"))).toBe(true);
  });
});

describe("the consent form of a desktop app", () => {
  beforeEach(() => {
    mockConsent.mockResolvedValue({
      data: {
        redirect: true,
        url: "cursor://anysphere.cursor-mcp/oauth/callback?code=x",
      },
      error: null,
    });
  });

  it.each([
    ["en", "Allow", CONNECTED.en],
    ["pl", "Zezwól", CONNECTED.pl],
    ["en", "Deny", NOT_CONNECTED.en],
    ["pl", "Odmów", NOT_CONNECTED.pl],
  ] as const)(
    "says in %s after %s that the page can be closed, instead of the buttons",
    async (locale, name, text) => {
      const user = await renderForm({ locale, ...CURSOR });

      await user.click(button(name));

      const status = await screen.findByRole("status");
      expect(status.textContent).toBe(text);
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(mockConsent).toHaveBeenCalledTimes(1);
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["en", "Allow"],
    ["pl", "Zezwól"],
    ["en", "Deny"],
    ["pl", "Odmów"],
  ] as const)(
    "shows in %s after %s no warning, destination or access any more",
    async (locale, name) => {
      const user = await renderForm({ locale, ...CURSOR });
      const texts = [
        OWN_COMPUTER[locale],
        BACK_TO_CURSOR[locale],
        ACCESS_TO_ALFA[locale],
      ];
      for (const text of texts) {
        expect(document.body).toHaveTextContent(text);
      }

      await user.click(button(name));

      await screen.findByRole("status");
      for (const text of texts) {
        expect(document.body).not.toHaveTextContent(text);
      }
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    },
  );

  it("says nothing about the end before the answer is there", async () => {
    mockConsent.mockReturnValue(new Promise(() => undefined));
    const user = await renderForm(CURSOR);

    await user.click(button("Allow"));

    expect(document.body).not.toHaveTextContent(CONNECTED.en);
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it.each([
    [
      "a refusal",
      "Allow",
      () =>
        mockConsent.mockResolvedValue({
          data: null,
          error: { status: 403, code: "MCP_CONNECT_REFUSED" },
        }),
      "You cannot connect AI apps in this organization.",
    ],
    [
      "a lost connection",
      "Deny",
      () => mockConsent.mockRejectedValue(new Error("offline")),
      "Connection error. Please try again.",
    ],
  ] as const)(
    "keeps the buttons and says why after %s",
    async (_label, name, fail, text) => {
      fail();
      const user = await renderForm(CURSOR);

      await user.click(button(name));

      expect(await screen.findByText(text)).toHaveAttribute("role", "alert");
      expect(document.body).not.toHaveTextContent(/You can close this page/);
      expect(document.body).toHaveTextContent(OWN_COMPUTER.en);
      expect(document.body).toHaveTextContent(BACK_TO_CURSOR.en);
      expect(document.body).toHaveTextContent(ACCESS_TO_ALFA.en);
      expect(isUsable(button("Allow"))).toBe(true);
      expect(isUsable(button("Deny"))).toBe(true);
    },
  );

  it.each([
    ["an https app that only calls itself Cursor", { clientName: "Cursor" }],
    [
      "an app on a local address",
      { runsOnThisComputer: true, redirectHost: "localhost:8787" },
    ],
  ])("does not say so for %s", async (_label, options) => {
    const user = await renderForm(options);

    await user.click(button("Allow"));

    await waitFor(() => expect(mockConsent).toHaveBeenCalled());
    expect(document.body).not.toHaveTextContent(/You can close this page/);
    expect(document.body).toHaveTextContent(ACCESS_TO_ALFA.en);
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(isUsable(button("Allow"))).toBe(false);
  });
});
