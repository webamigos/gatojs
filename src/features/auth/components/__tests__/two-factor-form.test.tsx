import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockVerifyTotp, mockVerifyBackupCode, mockNavigate } = vi.hoisted(
  () => ({
    mockVerifyTotp: vi.fn(),
    mockVerifyBackupCode: vi.fn(),
    mockNavigate: vi.fn(),
  }),
);

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    twoFactor: {
      verifyTotp: mockVerifyTotp,
      verifyBackupCode: mockVerifyBackupCode,
    },
  },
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
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { TwoFactorForm } from "../two-factor-form";

const EN = {
  locale: "en",
  messages: { ...coreEn, auth: authEn },
  title: "Enter the code from your app",
  code: "Code from the app",
  backup: "Backup code",
  confirm: "Confirm",
  useBackup: "Use a backup code",
  useApp: "Use a code from the app",
  back: "Back to sign in",
  signIn: "/en/sign-in",
  lostPhone: "No phone and no backup codes? Contact your administrator.",
  wrongCode:
    "The code is wrong or was already used. Check that your phone sets its time automatically.",
  wrongBackup: "This backup code is wrong or was already used.",
  expired: "This sign-in has expired. Sign in again.",
  locked: "Too many attempts. Try again in 15 minutes.",
  rateLimited: "Too many attempts in a short time. Wait 10 seconds.",
  tryAgain: "The previous attempt is still being checked. Try again.",
  suspended: "Your account is suspended. Contact an administrator.",
  generic: "Something went wrong. Try again.",
};

const PL: typeof EN = {
  locale: "pl",
  messages: { ...corePl, auth: authPl } as unknown as typeof EN.messages,
  title: "Podaj kod z aplikacji",
  code: "Kod z aplikacji",
  backup: "Kod zapasowy",
  confirm: "Potwierdź",
  useBackup: "Użyj kodu zapasowego",
  useApp: "Użyj kodu z aplikacji",
  back: "Wróć do logowania",
  signIn: "/sign-in",
  lostPhone:
    "Nie masz telefonu ani kodów zapasowych? Skontaktuj się z administratorem.",
  wrongCode:
    "Kod jest nieprawidłowy albo został już użyty. Sprawdź, czy telefon ustawia czas automatycznie.",
  wrongBackup: "Ten kod zapasowy jest nieprawidłowy albo został już użyty.",
  expired: "Czas na podanie kodu minął. Zaloguj się ponownie.",
  locked: "Zbyt wiele prób. Spróbuj ponownie za 15 minut.",
  rateLimited: "Zbyt wiele prób w krótkim czasie. Odczekaj 10 sekund.",
  tryAgain: "Poprzednia próba jest jeszcze sprawdzana. Spróbuj ponownie.",
  suspended: "Twoje konto jest zawieszone. Skontaktuj się z administratorem.",
  generic: "Coś poszło nie tak. Spróbuj ponownie.",
};

const ACCEPTED = {
  data: { token: "t-1", user: { id: "user-anna" } },
  error: null,
};
const RAW_MESSAGE = "raw server text";

function refused(status: number, code?: string) {
  return {
    data: null,
    error: { status, statusText: "x", message: RAW_MESSAGE, code },
  };
}

function open(next?: string, texts: typeof EN = EN): UserEvent {
  const user = userEvent.setup();
  render(
    <TestIntlProvider locale={texts.locale} messages={texts.messages}>
      <TwoFactorForm next={next} />
    </TestIntlProvider>,
  );
  return user;
}

function control(name: string): HTMLElement {
  return (
    screen.queryByRole("button", { name }) ?? screen.getByRole("link", { name })
  );
}

function field(name: string): HTMLElement {
  return screen.getByRole("textbox", { name });
}

async function send(
  user: UserEvent,
  code: string,
  texts: typeof EN = EN,
): Promise<void> {
  const input = screen.getByRole("textbox");
  await user.clear(input);
  await user.type(input, code);
  await user.click(screen.getByRole("button", { name: texts.confirm }));
}

function distinctSignInAddresses(): string[] {
  const addresses = screen
    .getAllByRole("link")
    .map((link) => link.getAttribute("href") ?? "")
    .filter((href) => href.includes("/sign-in"));
  return [...new Set(addresses)];
}

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/en/two-factor");
});

describe.each([EN, PL])("TwoFactorForm texts ($locale)", (texts) => {
  it("asks for the code from the app and offers the other ways", () => {
    open(undefined, texts);

    expect(screen.getByText(texts.title)).toBeInTheDocument();
    expect(field(texts.code)).toBeInTheDocument();
    expect(control(texts.useBackup)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: texts.back })).toHaveAttribute(
      "href",
      texts.signIn,
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    [401, "INVALID_CODE", texts.wrongCode],
    [400, "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE", texts.expired],
    [401, "INVALID_TWO_FACTOR_COOKIE", texts.expired],
    [400, "TOTP_NOT_ENABLED", texts.expired],
    [429, "ACCOUNT_TEMPORARILY_LOCKED", texts.locked],
    [429, "TWO_FACTOR_TRY_AGAIN", texts.tryAgain],
    [429, undefined, texts.rateLimited],
    [429, "SOMETHING_NEW", texts.rateLimited],
    [403, "BANNED_USER", texts.suspended],
    [500, undefined, texts.generic],
    [400, "SOMETHING_NEW", texts.generic],
  ])(
    "announces the answer %i %s and stays on the page",
    async (status, code, text) => {
      mockVerifyTotp.mockResolvedValue(refused(status, code));
      const user = open("/invoices", texts);

      await send(user, "829898", texts);

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(document.body).not.toHaveTextContent(RAW_MESSAGE);
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  it.each([
    [401, "INVALID_BACKUP_CODE", texts.wrongBackup],
    [400, "BACKUP_CODES_NOT_ENABLED", texts.expired],
    [429, "ACCOUNT_TEMPORARILY_LOCKED", texts.locked],
    [429, "TWO_FACTOR_TRY_AGAIN", texts.tryAgain],
  ])(
    "announces the answer %i %s to a backup code",
    async (status, code, text) => {
      mockVerifyBackupCode.mockResolvedValue(refused(status, code));
      const user = open("/invoices", texts);
      await user.click(control(texts.useBackup));

      await send(user, "Kx9Lm-2PqRs", texts);

      expect(await screen.findByRole("alert")).toHaveTextContent(text);
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );
});

describe.each([EN, PL])("TwoFactorForm lost phone ($locale)", (texts) => {
  it("names the administrator only in the backup view", async () => {
    const user = open(undefined, texts);
    expect(screen.queryByText(texts.lostPhone)).not.toBeInTheDocument();

    await user.click(control(texts.useBackup));
    expect(screen.getByText(texts.lostPhone)).toBeInTheDocument();

    await user.click(control(texts.useApp));
    expect(screen.queryByText(texts.lostPhone)).not.toBeInTheDocument();
  });
});

describe("TwoFactorForm code field", () => {
  it("has the focus when the page opens", () => {
    open();

    expect(field("Code from the app")).toHaveFocus();
  });

  it("opens the number keyboard and lets the phone fill the code in", () => {
    open();

    expect(field("Code from the app")).toHaveAttribute("inputmode", "numeric");
    expect(field("Code from the app")).toHaveAttribute(
      "autocomplete",
      "one-time-code",
    );
  });

  it("takes letters for a backup code", async () => {
    const user = open();
    await user.click(control("Use a backup code"));

    expect(field("Backup code")).not.toHaveAttribute("inputmode", "numeric");
  });

  it.each([
    [" 559 145 ", "559145"],
    ["012345", "012345"],
  ])("sends %j as %s", async (typed, code) => {
    mockVerifyTotp.mockResolvedValue(ACCEPTED);
    const user = open();

    await send(user, typed);

    await waitFor(() => expect(mockVerifyTotp).toHaveBeenCalledTimes(1));
    expect(mockVerifyTotp.mock.calls[0]?.[0]).toEqual({ code });
    expect(mockVerifyBackupCode).not.toHaveBeenCalled();
  });

  it("sends the code on Enter", async () => {
    mockVerifyTotp.mockResolvedValue(ACCEPTED);
    const user = open();

    await user.type(field("Code from the app"), "559145{Enter}");

    await waitFor(() => expect(mockVerifyTotp).toHaveBeenCalledTimes(1));
  });

  it.each(["", "   "])(
    "spends no attempt on the empty code %j",
    async (typed) => {
      mockVerifyTotp.mockResolvedValue(refused(401, "INVALID_CODE"));
      const user = open();

      await user.type(field("Code from the app"), `${typed}{Enter}`);

      expect(mockVerifyTotp).not.toHaveBeenCalled();
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  it("sends a code once when it is confirmed again before the answer", async () => {
    const request = Promise.withResolvers<unknown>();
    mockVerifyTotp.mockReturnValue(request.promise);
    const user = open("/invoices");
    await send(user, "559145");

    const confirm = document.querySelector<HTMLElement>("[type=submit]");
    expect(confirm).not.toBeNull();
    await user.click(confirm ?? document.body);
    await user.type(screen.getByRole("textbox"), "{Enter}");
    await act(async () => request.resolve(ACCEPTED));

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
    expect(mockVerifyTotp).toHaveBeenCalledTimes(1);
  });
});

describe("TwoFactorForm after the answer", () => {
  it.each([
    ["/invoices", "/invoices"],
    ["/invoices?page=2#top", "/invoices?page=2#top"],
    [undefined, "/dashboard"],
    ["", "/dashboard"],
    ["//evil.example", "/dashboard"],
    ["https://evil.example/x", "/dashboard"],
    ["/\\evil.example", "/dashboard"],
    ["javascript:alert(1)", "/dashboard"],
  ])("a correct code with next %j goes to %s", async (next, address) => {
    mockVerifyTotp.mockResolvedValue(ACCEPTED);
    const user = open(next);

    await send(user, "559145");

    await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
    expect(mockNavigate.mock.calls).toEqual([[address]]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("does not leave before the answer comes", async () => {
    mockVerifyTotp.mockReturnValue(new Promise(() => undefined));
    const user = open("/invoices");

    await send(user, "559145");

    expect(mockVerifyTotp).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("accepts a correct code after a wrong one", async () => {
    mockVerifyTotp
      .mockResolvedValueOnce(refused(401, "INVALID_CODE"))
      .mockResolvedValueOnce(ACCEPTED);
    const user = open("/invoices");
    await send(user, "829898");
    await screen.findByRole("alert");

    await send(user, "559145");

    await waitFor(() =>
      expect(mockNavigate.mock.calls).toEqual([["/invoices"]]),
    );
  });

  it("announces a lost connection and lets the user try again", async () => {
    mockVerifyTotp
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce(ACCEPTED);
    const user = open("/invoices");
    await send(user, "559145");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Connection error\. Please try again\.|Something went wrong\. Try again\./,
    );
    expect(mockNavigate).not.toHaveBeenCalled();

    await send(user, "559145");
    await waitFor(() =>
      expect(mockNavigate.mock.calls).toEqual([["/invoices"]]),
    );
  });

  it.each([
    ["/invoices", "/invoices"],
    [undefined, "/dashboard"],
    ["//evil.example", "/dashboard"],
  ])(
    "someone already signed in goes on with next %j to %s without an error",
    async (next, address) => {
      mockVerifyTotp.mockResolvedValue(refused(403, "TWO_FACTOR_NOT_PENDING"));
      const user = open(next);

      await send(user, "559145");

      await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
      expect(mockNavigate.mock.calls).toEqual([[address]]);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("someone already signed in goes on after a backup code too", async () => {
    mockVerifyBackupCode.mockResolvedValue(
      refused(403, "TWO_FACTOR_NOT_PENDING"),
    );
    const user = open("/invoices");
    await user.click(control("Use a backup code"));

    await send(user, "aB3dE-fG7hJ");

    await waitFor(() =>
      expect(mockNavigate.mock.calls).toEqual([["/invoices"]]),
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

const SIGNED_QUERY =
  "?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1";

describe.each([
  [SIGNED_QUERY, `/en/sign-in${SIGNED_QUERY}`],
  ["?next=%2Finvoices%3Fpage%3D2", "/en/sign-in?next=%2Finvoices%3Fpage%3D2"],
  ["?note=a%20b&empty&mark=%7Ex", "/en/sign-in?note=a%20b&empty&mark=%7Ex"],
  ["", "/en/sign-in"],
])("TwoFactorForm opened with the query %j", (query, address) => {
  beforeEach(() => {
    window.history.replaceState(null, "", `/en/two-factor${query}`);
  });

  it("links back to sign-in with the same query in both views", async () => {
    const user = open();
    expect(distinctSignInAddresses()).toEqual([address]);

    await user.click(control("Use a backup code"));
    expect(distinctSignInAddresses()).toEqual([address]);
  });

  it.each([
    [400, "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE"],
    [401, "INVALID_TWO_FACTOR_COOKIE"],
    [400, "TOTP_NOT_ENABLED"],
  ])("keeps the query after %i %s", async (status, code) => {
    mockVerifyTotp.mockResolvedValue(refused(status, code));
    const user = open();

    await send(user, "559145");
    await screen.findByRole("alert");

    expect(distinctSignInAddresses()).toEqual([address]);
  });
});

describe("TwoFactorForm on the Polish address", () => {
  it("links to the Polish sign-in page with the whole query", async () => {
    window.history.replaceState(null, "", `/two-factor${SIGNED_QUERY}`);
    mockVerifyTotp.mockResolvedValue(refused(401, "INVALID_TWO_FACTOR_COOKIE"));
    const user = open(undefined, PL);

    await send(user, "559145", PL);
    await screen.findByRole("alert");

    expect(distinctSignInAddresses()).toEqual([
      "/sign-in?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1",
    ]);
  });
});

describe("TwoFactorForm backup view", () => {
  it.each([
    ["aB3dEfG7hJ", "aB3dE-fG7hJ"],
    [" Kx9Lm-2PqRs ", "Kx9Lm-2PqRs"],
  ])("sends %j as the backup code %s", async (typed, code) => {
    mockVerifyBackupCode.mockResolvedValue(ACCEPTED);
    const user = open("/invoices");
    await user.click(control("Use a backup code"));

    await send(user, typed);

    await waitFor(() =>
      expect(mockNavigate.mock.calls).toEqual([["/invoices"]]),
    );
    expect(mockVerifyBackupCode.mock.calls.map(([body]) => body)).toEqual([
      { code },
    ]);
    expect(mockVerifyTotp).not.toHaveBeenCalled();
  });

  it("replaces the field and moves the focus to it", async () => {
    const user = open();

    await user.click(control("Use a backup code"));

    expect(field("Backup code")).toHaveFocus();
    expect(
      screen.queryByRole("textbox", { name: "Code from the app" }),
    ).not.toBeInTheDocument();
  });

  it("goes back to the code from the app", async () => {
    mockVerifyTotp.mockResolvedValue(ACCEPTED);
    const user = open("/invoices");
    await user.click(control("Use a backup code"));
    await user.click(control("Use a code from the app"));

    expect(field("Code from the app")).toHaveFocus();
    expect(
      screen.queryByRole("textbox", { name: "Backup code" }),
    ).not.toBeInTheDocument();

    await send(user, "559145");
    await waitFor(() => expect(mockVerifyTotp).toHaveBeenCalledTimes(1));
    expect(mockVerifyTotp.mock.calls[0]?.[0]).toEqual({ code: "559145" });
    expect(mockVerifyBackupCode).not.toHaveBeenCalled();
  });
});
