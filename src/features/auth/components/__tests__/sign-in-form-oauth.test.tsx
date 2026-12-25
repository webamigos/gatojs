import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockEmail, mockMagicLink, mockNavigate, toastSpies } = vi.hoisted(
  () => ({
    mockEmail: vi.fn(),
    mockMagicLink: vi.fn(),
    mockNavigate: vi.fn(),
    toastSpies: {
      error: vi.fn(),
      success: vi.fn(),
      message: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
    },
  }),
);

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signIn: { email: mockEmail, magicLink: mockMagicLink } },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/i18n/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/routing")>()),
  useRouter: () => ({
    push: mockNavigate,
    replace: mockNavigate,
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({ toast: toastSpies }));

import { SignInForm, type SignInFormProps } from "../sign-in-form";

const SIGNED_QUERY =
  "?client_id=client-1&scope=files%3Aread&ba_param=client_id&ba_param=scope&sig=s-1";

const EN = {
  locale: "en",
  messages: { ...coreEn, auth: authEn },
  path: "/en/sign-in",
  email: "Email",
  password: "Password",
  submit: "Sign in",
  magicLink: "Email me a sign-in link",
  expired:
    "This connection request expired. Start the connection again from your AI app.",
  cleanLink: "Sign in without connecting",
  startAgain: "After you sign in, start the connection again from your AI app.",
};

const PL: typeof EN = {
  locale: "pl",
  messages: { ...corePl, auth: authPl } as unknown as typeof EN.messages,
  path: "/sign-in",
  email: "Email",
  password: "Hasło",
  submit: "Zaloguj się",
  magicLink: "Wyślij mi link do logowania",
  expired:
    "Ta prośba o połączenie wygasła. Rozpocznij łączenie ponownie w swojej aplikacji AI.",
  cleanLink: "Zaloguj się bez łączenia",
  startAgain:
    "Po zalogowaniu rozpocznij łączenie ponownie w swojej aplikacji AI.",
};

const INVALID_SIGNATURE = {
  data: null,
  error: {
    error: "invalid_signature",
    status: 400,
    statusText: "Bad Request",
  },
};

function form(props: SignInFormProps, texts: typeof EN) {
  return (
    <TestIntlProvider locale={texts.locale} messages={texts.messages}>
      <SignInForm {...props} />
    </TestIntlProvider>
  );
}

function openAt(search: string, props: SignInFormProps = {}, texts = EN) {
  window.history.replaceState(null, "", `${texts.path}${search}`);
  return render(form(props, texts));
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function signIn(texts = EN): Promise<void> {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(texts.email), "anna@example.com");
  await user.type(screen.getByLabelText(texts.password), "Password-123");
  await user.click(screen.getByRole("button", { name: texts.submit }));
  await waitFor(() => expect(mockEmail).toHaveBeenCalledTimes(1));
  await settle();
}

async function requestMagicLink(
  texts = EN,
  user: UserEvent = userEvent.setup(),
): Promise<void> {
  await user.type(screen.getByLabelText(texts.email), "anna@example.com");
  await user.click(screen.getByRole("button", { name: texts.magicLink }));
  await waitFor(() => expect(mockMagicLink).toHaveBeenCalledTimes(1));
}

function toasts(): unknown[][] {
  return Object.values(toastSpies).flatMap((spy) => spy.mock.calls);
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  window.history.replaceState(null, "", "/");
});

describe("SignInForm after an answer that continues an OAuth flow", () => {
  it.each([
    ["on the signed address", SIGNED_QUERY],
    ["on an address without the request", ""],
  ])("neither navigates nor shows a toast %s", async (_case, search) => {
    mockEmail.mockResolvedValue({
      data: { redirect: true, url: "/oauth/consent?a=1" },
      error: null,
    });
    openAt(search, { next: "/invoices" });

    await signIn();

    expect(mockNavigate.mock.calls).toEqual([]);
    expect(toasts()).toEqual([]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["redirect false", "", { redirect: false }],
    ["redirect false on the signed address", SIGNED_QUERY, { redirect: false }],
    [
      "redirect false and an address",
      SIGNED_QUERY,
      { redirect: false, url: "/oauth/consent?a=1" },
    ],
    [
      "an address without redirect",
      SIGNED_QUERY,
      { url: "/oauth/consent?a=1", user: { id: "user-anna" } },
    ],
  ])("goes to next after %s", async (_case, search, data) => {
    mockEmail.mockResolvedValue({ data, error: null });
    openAt(search, { next: "/invoices" });

    await signIn();

    expect(mockNavigate.mock.calls).toEqual([["/invoices"]]);
    expect(toasts()).toEqual([]);
  });

  it.each([
    ["another host", "//evil.example"],
    ["an absolute address", "https://evil.example/x"],
    ["no next", undefined],
  ])(
    "goes home from the signed address with next as %s",
    async (_case, next) => {
      mockEmail.mockResolvedValue({ data: { redirect: false }, error: null });
      openAt(SIGNED_QUERY, { next });

      await signIn();

      expect(mockNavigate.mock.calls).toEqual([["/dashboard"]]);
    },
  );

  it("never goes to an address given in the query of the page", async () => {
    const assign = vi.fn();
    const setHref = vi.fn();
    const search = `${SIGNED_QUERY}&redirect=true&url=https%3A%2F%2Fevil.example`;
    window.history.replaceState(null, "", `/en/sign-in${search}`);
    vi.stubGlobal("location", {
      origin: "http://localhost:3000",
      pathname: "/en/sign-in",
      search,
      assign,
      replace: assign,
      get href() {
        return `http://localhost:3000/en/sign-in${search}`;
      },
      set href(address: string) {
        setHref(address);
      },
    });
    mockEmail.mockResolvedValue({
      data: { redirect: false, user: { id: "user-anna" } },
      error: null,
    });
    try {
      render(form({}, EN));

      await signIn();

      expect(mockNavigate.mock.calls).toEqual([["/dashboard"]]);
      expect(assign.mock.calls).toEqual([]);
      expect(setHref.mock.calls).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("SignInForm when the OAuth request expired", () => {
  it.each([
    ["English", EN, "/en/sign-in"],
    ["Polish", PL, "/sign-in"],
  ])(
    "says so in %s and links to a sign-in without the query",
    async (_language, texts, cleanAddress) => {
      mockEmail.mockResolvedValue(INVALID_SIGNATURE);
      openAt(SIGNED_QUERY, { next: "/invoices" }, texts);

      await signIn(texts);

      const alert = screen.getByRole("alert");
      expect(within(alert).getByText(texts.expired)).toBeInTheDocument();
      expect(
        within(alert).getByRole("link", { name: texts.cleanLink }),
      ).toHaveAttribute("href", cleanAddress);
      expect(toasts()).toEqual([]);
      expect(mockNavigate.mock.calls).toEqual([]);
    },
  );

  it.each([
    ["no query", ""],
    ["only a signature", "?sig=s-1&ba_param=a"],
    ["only a client", "?client_id=client-1"],
  ])("gives the general error on an address with %s", async (_case, search) => {
    mockEmail.mockResolvedValue(INVALID_SIGNATURE);
    openAt(search, { next: "/invoices" });

    await signIn();

    expect(toasts()).toEqual([["Could not sign in"]]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(EN.expired)).not.toBeInTheDocument();
    expect(mockNavigate.mock.calls).toEqual([]);
  });

  it.each([
    [
      "a wrong password",
      {
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
        status: 401,
        statusText: "Unauthorized",
      },
      "Could not sign in",
    ],
    [
      "another OAuth error",
      {
        error: "invalid_request",
        status: 400,
        statusText: "Bad Request",
      },
      "Could not sign in",
    ],
    [
      "a suspended account",
      { code: "BANNED_USER", status: 403, statusText: "Forbidden" },
      "Your account is suspended. Contact an administrator.",
    ],
  ])(
    "keeps the usual text for %s on the signed address",
    async (_case, error, text) => {
      mockEmail.mockResolvedValue({ data: null, error });
      openAt(SIGNED_QUERY);

      await signIn();

      expect(toasts()).toEqual([[text]]);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("drops the message once the clean address is open", async () => {
    mockEmail.mockResolvedValue(INVALID_SIGNATURE);
    const view = openAt(SIGNED_QUERY);
    await signIn();
    const link = within(screen.getByRole("alert")).getByRole("link");
    const keepPage = (event: Event) => event.preventDefault();
    document.addEventListener("click", keepPage, { capture: true, once: true });

    fireEvent.click(link);
    window.history.replaceState(null, "", "/en/sign-in");
    view.rerender(form({}, EN));
    await settle();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
  });

  it("drops the message when the next attempt fails for another reason", async () => {
    mockEmail.mockResolvedValueOnce(INVALID_SIGNATURE);
    openAt(SIGNED_QUERY);
    await signIn();
    expect(screen.getByRole("alert")).toHaveTextContent(EN.expired);
    mockEmail.mockRejectedValueOnce(new Error("network down"));

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() =>
      expect(toasts()).toEqual([["Connection error. Please try again."]]),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("SignInForm with a magic link during an OAuth request", () => {
  const magicLink = { expiresInMinutes: 15 };

  it.each([
    [
      "English",
      EN,
      "If anna@example.com can sign in here, a link is on its way. It works for 15 minutes.",
    ],
    [
      "Polish",
      PL,
      "Jeśli adres anna@example.com może się tu logować, wysłaliśmy na niego link. Link działa przez 15 minut.",
    ],
  ])(
    "says in %s that the connection has to start again",
    async (_language, texts, sent) => {
      mockMagicLink.mockResolvedValue({ data: { status: true }, error: null });
      openAt(SIGNED_QUERY, { magicLink }, texts);

      await requestMagicLink(texts);

      const status = await screen.findByRole("status");
      expect(status).toHaveTextContent(sent);
      expect(status).toHaveTextContent(texts.startAgain);
    },
  );

  it("says it also when the link is the only way to sign in", async () => {
    mockMagicLink.mockResolvedValue({ data: { status: true }, error: null });
    openAt(SIGNED_QUERY, { magicLink, passwordEnabled: false });

    await requestMagicLink();

    expect(await screen.findByRole("status")).toHaveTextContent(EN.startAgain);
  });

  it.each([
    ["no query", ""],
    ["only next", "?next=%2Finvoices"],
    ["only a signature", "?sig=s-1"],
  ])("says nothing about it on an address with %s", async (_case, search) => {
    mockMagicLink.mockResolvedValue({ data: { status: true }, error: null });
    openAt(search, { magicLink });

    await requestMagicLink();

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Check your inbox",
    );
    expect(screen.queryByText(/AI app/)).not.toBeInTheDocument();
  });

  it("asks for the same link as without an OAuth request", async () => {
    mockMagicLink.mockResolvedValue({ data: { status: true }, error: null });
    openAt(SIGNED_QUERY, { magicLink, next: "//evil.example" });

    await requestMagicLink();
    await screen.findByRole("status");

    expect(mockMagicLink.mock.calls).toEqual([
      [{ email: "anna@example.com", callbackURL: "/dashboard" }],
    ]);
  });

  it("says that the request expired and keeps the form", async () => {
    mockMagicLink.mockResolvedValue(INVALID_SIGNATURE);
    openAt(SIGNED_QUERY, { magicLink });

    await requestMagicLink();

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(EN.expired)).toBeInTheDocument();
    expect(
      within(alert).getByRole("link", { name: EN.cleanLink }),
    ).toHaveAttribute("href", "/en/sign-in");
    expect(toasts()).toEqual([]);
    expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("anna@example.com");
  });

  it("drops the expired message while the next link request is pending", async () => {
    mockMagicLink.mockResolvedValueOnce(INVALID_SIGNATURE);
    mockMagicLink.mockReturnValueOnce(new Promise(() => undefined));
    openAt(SIGNED_QUERY, { magicLink });
    await requestMagicLink();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This connection request expired. Start the connection again from your AI app.",
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Email me a sign-in link" }));

    await waitFor(() => expect(mockMagicLink).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Sending..." })).toBeDisabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Sign in without connecting" }),
    ).not.toBeInTheDocument();
  });

  it("gives the usual text for the same answer without an OAuth request", async () => {
    mockMagicLink.mockResolvedValue(INVALID_SIGNATURE);
    openAt("", { magicLink });

    await requestMagicLink();
    await settle();

    expect(toasts()).toEqual([["Connection error. Please try again."]]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says that the request expired when the link is sent again too late", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      mockMagicLink.mockResolvedValueOnce({
        data: { status: true },
        error: null,
      });
      mockMagicLink.mockResolvedValueOnce(INVALID_SIGNATURE);
      const user = userEvent.setup({
        advanceTimers: (ms) => vi.advanceTimersByTime(ms),
      });
      openAt(SIGNED_QUERY, { magicLink });
      await requestMagicLink(EN, user);
      await screen.findByRole("status");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });

      await user.click(screen.getByRole("button", { name: "Send again" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(EN.expired);
      expect(toasts()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
