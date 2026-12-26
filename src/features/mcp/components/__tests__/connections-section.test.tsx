import type { ReactNode } from "react";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { expectFocusToSettleOn } from "@/test/browser-focus";
import { answerQuestion, findQuestion } from "@/test/confirm-dialog";
import { TestIntlProvider } from "@/test/intl";
import { MESSAGES, type TestLocale } from "../../__tests__/server-intl-fixture";

const { config, state, disconnect, refresh, toasts, successes } = vi.hoisted(
  () => ({
    config: {} as { auth?: unknown },
    state: { locale: "en" as "en" | "pl", connections: [] as unknown[] },
    disconnect: vi.fn(),
    refresh: vi.fn(),
    toasts: [] as unknown[],
    successes: [] as unknown[],
  }),
);

vi.mock("@/gato.config", () => ({ default: config }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("../../__tests__/server-intl-fixture");
  return serverIntl(state);
});
vi.mock("@/shared/lib/auth/org-context", () => ({
  getOrgContext: async () => ({
    userId: "user-1",
    organizationId: "org-1",
    orgRole: "member",
    memberRole: "member",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
    timezone: "Europe/Warsaw",
  }),
}));
vi.mock("@/features/mcp/services/queries/my-connections-query", () => ({
  getMyConnections: async () => state.connections,
}));
vi.mock("@/features/mcp/services/commands/disconnect-command", () => ({
  disconnectCommand: disconnect,
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("sonner", () => ({
  toast: {
    error: (text: unknown) => toasts.push(text),
    success: (text: unknown) => successes.push(text),
  },
}));

const CLAUDE = {
  clientId: "client-1",
  clientName: "Claude",
  redirectHost: "claude.ai",
  desktopApp: null,
  scopes: ["mcp:read", "offline_access"],
  connectedAt: new Date("2027-01-14T23:30:00.000Z"),
  lastUsedAt: new Date("2027-01-20T23:30:00.000Z"),
};
const NOT_USED = {
  clientId: "client-2",
  clientName: null,
  redirectHost: null,
  desktopApp: null,
  scopes: ["mcp:read"],
  connectedAt: new Date("2027-01-10T12:00:00.000Z"),
  lastUsedAt: null,
};
const CURSOR = {
  ...CLAUDE,
  clientId: "client-3",
  clientName: "Helper",
  redirectHost: null,
  desktopApp: "Cursor",
};
const SEVERAL = {
  ...CLAUDE,
  clientId: "client-4",
  clientName: "Tool",
  redirectHost: null,
};
const QUESTION = {
  en: "Disconnect Claude? It will lose access to this organization's data. To use it again, connect it from the app.",
  pl: "Odłączyć Claude? Aplikacja straci dostęp do danych tej organizacji. Aby znów jej używać, połącz ją ponownie z poziomu aplikacji.",
};
const QUESTION_WITHOUT_A_NAME =
  "Disconnect App without a name? It will lose access to this organization's data. To use it again, connect it from the app.";
const FAILURE = "This AI app is not connected any more.";

async function openSection({
  locale = "en",
  serviceMode = false,
}: { locale?: TestLocale; serviceMode?: boolean } = {}) {
  state.locale = locale;
  const { moduleSlots } = await import("@/modules.generated");
  const section = moduleSlots.find(
    ({ module, slot }) => module === "mcp" && slot === "account.sections",
  );
  expect(section).toBeDefined();
  const loaded = await section?.component();
  const Section = loaded?.default as unknown as (props: {
    userId: string;
  }) => Promise<ReactNode>;
  render(
    <TestIntlProvider
      locale={locale}
      messages={MESSAGES[locale]}
      timeZone="UTC"
    >
      <ServiceModeProvider
        active={serviceMode}
        organizationId="org-1"
        organizationName="Alfa"
      >
        <TimezoneProvider timezone="Europe/Warsaw">
          {await Section({ userId: "user-1" })}
        </TimezoneProvider>
      </ServiceModeProvider>
    </TestIntlProvider>,
  );
  return userEvent.setup();
}

function disconnectButtons(): HTMLElement[] {
  return screen.getAllByRole("button", { name: /^Disconnect/ });
}

function detailOf(label: string): string | null | undefined {
  const term = screen
    .getAllByRole("term")
    .find(({ textContent }) => textContent?.replace(/:$/, "") === label);
  return term?.nextElementSibling?.textContent;
}

beforeEach(() => {
  delete config.auth;
  state.connections = [CLAUDE, NOT_USED];
  toasts.length = 0;
  successes.length = 0;
  disconnect.mockResolvedValue({ success: true });
});

describe("the section of connected AI apps", () => {
  it.each([
    ["en", "Connected AI apps", "1/15/27", "1/21/27"],
    ["pl", "Połączone aplikacje AI", "15.01.2027", "21.01.2027"],
  ] as const)(
    "names the app and its host, with days of the organization's timezone, in %s",
    async (locale, title, connected, used) => {
      state.connections = [CLAUDE];

      await openSection({ locale });

      expect(document.body).toHaveTextContent(title);
      expect(document.body).toHaveTextContent("Claude");
      expect(document.body).toHaveTextContent("claude.ai");
      expect(document.body).toHaveTextContent(connected);
      expect(document.body).toHaveTextContent(used);
      expect(screen.getAllByRole("button")).toHaveLength(1);
    },
  );

  it("keeps its title below the sticky header when the title takes the focus", async () => {
    await openSection();

    expect(screen.getByText("Connected AI apps")).toHaveClass("scroll-mt-20");
  });

  it.each([
    ["en", "Changing your password disconnects all AI apps."],
    ["pl", "Zmiana hasła odłącza wszystkie aplikacje AI."],
  ] as const)(
    "says in %s what a new password does, only in a project with passwords",
    async (locale, sentence) => {
      await openSection({ locale });
      expect(document.body).toHaveTextContent(sentence);
      cleanup();

      config.auth = { magicLink: true, password: { enabled: false } };
      await openSection({ locale });
      expect(document.body).toHaveTextContent("Claude");
      expect(document.body).not.toHaveTextContent(sentence);
      expect(document.body).not.toHaveTextContent(/password|hasł/i);
    },
  );

  it.each([
    ["en", "an address", CLAUDE, "Address", "claude.ai"],
    ["pl", "an address", CLAUDE, "Adres", "claude.ai"],
    ["en", "a desktop app", CURSOR, "Address", "Cursor on your computer"],
    ["pl", "a desktop app", CURSOR, "Adres", "Cursor na Twoim komputerze"],
    ["en", "several addresses", SEVERAL, "Address", "several addresses"],
    ["pl", "several addresses", SEVERAL, "Adres", "kilka adresów"],
  ] as const)(
    "says in %s where an app with %s is",
    async (locale, _label, app, label, address) => {
      state.connections = [app];

      await openSection({ locale });

      expect(detailOf(label)).toBe(address);
    },
  );

  it.each([
    [
      "en",
      "These apps can view this organization's data on your behalf. Apps choose their own names, so check the address too.",
      "Last used",
      "Never",
    ],
    [
      "pl",
      "Te aplikacje mogą przeglądać dane tej organizacji w Twoim imieniu. Nazwę wybiera sama aplikacja, więc sprawdź też adres.",
      "Ostatnie użycie",
      "Nigdy",
    ],
  ] as const)(
    "says in %s what the apps can do and that one was never used",
    async (locale, description, label, never) => {
      state.connections = [NOT_USED];

      await openSection({ locale });

      expect(document.body).toHaveTextContent(description);
      expect(detailOf(label)).toBe(never);
    },
  );

  it("shows an app without a name, one host or any use", async () => {
    state.connections = [NOT_USED];

    await openSection();

    expect(document.body).toHaveTextContent("1/10/27");
    expect(document.body).not.toHaveTextContent(/null|undefined|1970|1\/1\/70/);
    expect(disconnectButtons()).toHaveLength(1);
  });

  it.each([
    ["en", "Connected AI apps"],
    ["pl", "Połączone aplikacje AI"],
  ] as const)(
    "has a short text instead of a list in %s",
    async (locale, title) => {
      state.connections = [];

      await openSection({ locale });

      const text = document.body.textContent ?? "";
      expect(text).toContain(title);
      expect(text.replace(title, "").trim()).toMatch(/\S+\s\S+/);
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    },
  );
});

describe("the button Disconnect", () => {
  it("disconnects its own app and loads the list again", async () => {
    const user = await openSection();

    await user.click(disconnectButtons()[1] as HTMLElement);
    await answerQuestion(QUESTION_WITHOUT_A_NAME, "Disconnect");

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(disconnect.mock.calls).toEqual([[{ clientId: "client-2" }]]);
    expect(toasts).toEqual([]);
  });

  it("opens one question and sends one request when both are clicked twice", async () => {
    const answer = Promise.withResolvers<{ success: boolean }>();
    disconnect.mockReturnValue(answer.promise);
    const user = await openSection();

    await user.dblClick(disconnectButtons()[0] as HTMLElement);
    const question = await findQuestion(QUESTION.en);
    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    await user.dblClick(
      within(question).getByRole("button", { name: "Disconnect" }),
    );
    await waitFor(() => expect(disconnect).toHaveBeenCalledTimes(1));
    answer.resolve({ success: true });

    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("asks nothing more while its request is running", async () => {
    disconnect.mockReturnValue(new Promise(() => {}));
    const user = await openSection();
    const [pressed] = disconnectButtons();
    await user.click(pressed as HTMLElement);
    await answerQuestion(QUESTION.en, "Disconnect");
    await waitFor(() =>
      expect(pressed).toHaveAttribute("aria-disabled", "true"),
    );

    await user.click(pressed as HTMLElement);

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["en", "Disconnect Claude", "Cancel", "Disconnect"],
    ["pl", "Odłącz: Claude", "Anuluj", "Odłącz"],
  ] as const)(
    "asks in %s first, and a no changes nothing",
    async (locale, name, cancel, action) => {
      const user = await openSection({ locale });

      await user.click(screen.getByRole("button", { name }));

      const question = await findQuestion(QUESTION[locale]);
      expect(
        within(question).getByRole("button", { name: action }),
      ).toHaveClass("bg-destructive");
      expect(disconnect).not.toHaveBeenCalled();
      await answerQuestion(QUESTION[locale], cancel);
      expect(disconnect).not.toHaveBeenCalled();
      expect(refresh).not.toHaveBeenCalled();
      expect([...toasts, ...successes]).toEqual([]);
    },
  );

  it("is not busy while the question is open", async () => {
    const user = await openSection();
    const [pressed] = disconnectButtons();

    await user.click(pressed as HTMLElement);
    await findQuestion(QUESTION.en);

    expect(pressed).toBeEnabled();
    expect(pressed).not.toHaveAttribute("aria-disabled", "true");
    expect(pressed?.querySelector("svg")).toBeNull();
  });

  it("can be pressed again after a no", async () => {
    const user = await openSection();

    await user.click(disconnectButtons()[0] as HTMLElement);
    await answerQuestion(QUESTION.en, "Cancel");
    await user.click(disconnectButtons()[0] as HTMLElement);
    await answerQuestion(QUESTION.en, "Disconnect");

    await waitFor(() =>
      expect(disconnect.mock.calls).toEqual([[{ clientId: "client-1" }]]),
    );
  });

  it("asks about an app without a name in words", async () => {
    const user = await openSection();

    await user.click(disconnectButtons()[1] as HTMLElement);
    await answerQuestion(QUESTION_WITHOUT_A_NAME, "Disconnect");

    await waitFor(() =>
      expect(successes).toEqual(["App without a name disconnected"]),
    );
  });

  it.each([
    [
      "en",
      "Disconnect Claude",
      "Disconnect",
      "Claude disconnected",
      "Connected AI apps",
    ],
    [
      "pl",
      "Odłącz: Claude",
      "Odłącz",
      "Odłączono: Claude",
      "Połączone aplikacje AI",
    ],
  ] as const)(
    "says in %s that the app is disconnected and moves the focus to the title",
    async (locale, name, action, message, title) => {
      const user = await openSection({ locale });

      await user.click(screen.getByRole("button", { name }));
      await answerQuestion(QUESTION[locale], action);

      await waitFor(() => expect(successes).toEqual([message]));
      await expectFocusToSettleOn(() => screen.getByText(title));
      expect(toasts).toEqual([]);
    },
  );

  it("moves the focus to the title when the answer comes after the question has closed", async () => {
    const answer = Promise.withResolvers<{ success: boolean }>();
    disconnect.mockReturnValue(answer.promise);
    const user = await openSection();
    await user.click(disconnectButtons()[0] as HTMLElement);
    await answerQuestion(QUESTION.en, "Disconnect");
    await expectFocusToSettleOn(() => disconnectButtons()[0] as HTMLElement);

    await act(async () => answer.resolve({ success: true }));

    await expectFocusToSettleOn(() => screen.getByText("Connected AI apps"));
  });

  it("a no leaves the focus on the button", async () => {
    const user = await openSection();
    const [pressed] = disconnectButtons();

    await user.click(pressed as HTMLElement);
    await answerQuestion(QUESTION.en, "Cancel");

    await expectFocusToSettleOn(() => pressed as HTMLElement);
  });

  it.each([
    [
      "refused",
      () =>
        disconnect.mockResolvedValue({
          success: false,
          code: "mcp.some-failure",
          error: FAILURE,
        }),
      FAILURE,
    ],
    [
      "lost",
      () => disconnect.mockRejectedValue(new Error("offline")),
      "Connection error. Please try again.",
    ],
  ])(
    "announces no success when the request was %s, and keeps the focus",
    async (_label, fail, message) => {
      fail();
      const user = await openSection();
      const [pressed] = disconnectButtons();

      await user.click(pressed as HTMLElement);
      await answerQuestion(QUESTION.en, "Disconnect");

      await waitFor(() => expect(toasts).toEqual([message]));
      expect(successes).toEqual([]);
      await expectFocusToSettleOn(() => pressed as HTMLElement);
    },
  );

  it("shows why the app could not be disconnected", async () => {
    disconnect.mockResolvedValue({
      success: false,
      code: "mcp.some-failure",
      error: FAILURE,
    });
    const user = await openSection();

    await user.click(disconnectButtons()[0] as HTMLElement);
    await answerQuestion(QUESTION.en, "Disconnect");

    await waitFor(() =>
      expect([...toasts, document.body.textContent].join("\n")).toContain(
        FAILURE,
      ),
    );
  });

  it("asks its own question in service mode too, and a no opens no second one", async () => {
    const user = await openSection({ serviceMode: true });

    await user.click(disconnectButtons()[0] as HTMLElement);
    await answerQuestion(QUESTION.en, "Cancel");

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it("asks in service mode after its own question, and Cancel changes nothing", async () => {
    const user = await openSection({ serviceMode: true });
    await user.click(disconnectButtons()[0] as HTMLElement);
    await findQuestion(QUESTION.en);
    expect(screen.queryByText("Service mode")).not.toBeInTheDocument();

    await answerQuestion(QUESTION.en, "Disconnect");
    await findQuestion("Service mode");
    expect(disconnect).not.toHaveBeenCalled();
    await answerQuestion("Service mode", "Cancel");

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(disconnect).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect([...toasts, ...successes]).toEqual([]);
  });

  it("sends the confirmation of the organization in service mode", async () => {
    const user = await openSection({ serviceMode: true });
    await user.click(disconnectButtons()[0] as HTMLElement);
    await answerQuestion(QUESTION.en, "Disconnect");
    await answerQuestion("Service mode", "Change");

    await waitFor(() =>
      expect(disconnect.mock.calls).toEqual([
        [
          { clientId: "client-1" },
          { serviceModeConfirmed: true, organizationId: "org-1" },
        ],
      ]),
    );
    await expectFocusToSettleOn(() => screen.getByText("Connected AI apps"));
    expect(successes).toEqual(["Claude disconnected"]);
  });
});
