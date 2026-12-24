import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import authPl from "../../i18n/pl.json";
import authEn from "../../i18n/en.json";

const { mockSignIn, mockSendVerificationEmail, mockPush, toastSpies } =
  vi.hoisted(() => ({
    mockSignIn: vi.fn(),
    mockSendVerificationEmail: vi.fn(),
    mockPush: vi.fn(),
    toastSpies: {
      error: vi.fn(),
      success: vi.fn(),
      message: vi.fn(),
      info: vi.fn(),
      warning: vi.fn(),
    },
  }));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: mockSignIn },
    sendVerificationEmail: mockSendVerificationEmail,
  },
}));
vi.mock("@/gato.config", () => ({
  default: { auth: { emailVerification: "required" } },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockPush }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: toastSpies }));

import { SignInForm } from "../sign-in-form";

const EN = {
  locale: "en",
  messages: { ...coreEn, auth: authEn },
  password: "Password",
  submit: "Sign in",
  notVerified:
    "Confirm your email address first. You will find the link in your inbox.",
  resend: "Send the link again",
  resent: "If the account needs confirmation, we sent a new link.",
};
const PL = {
  locale: "pl",
  messages: { ...corePl, auth: authPl },
  password: "Hasło",
  submit: "Zaloguj się",
  notVerified:
    "Najpierw potwierdź adres e-mail. Link znajdziesz w swojej skrzynce.",
  resend: "Wyślij link ponownie",
  resent: "Jeśli konto wymaga potwierdzenia, wysłaliśmy nowy link.",
};

const NOT_VERIFIED_ERROR = {
  data: null,
  error: {
    code: "EMAIL_NOT_VERIFIED",
    message: "Email not verified",
    status: 403,
    statusText: "Forbidden",
  },
};
const WRONG_PASSWORD_ERROR = {
  data: null,
  error: {
    code: "INVALID_EMAIL_OR_PASSWORD",
    message: "Invalid email or password",
    status: 401,
    statusText: "Unauthorized",
  },
};

function shownText(): string {
  return [
    document.body.textContent ?? "",
    ...Object.values(toastSpies).flatMap((spy) =>
      spy.mock.calls.map((call) => String(call[0])),
    ),
  ].join("\n");
}

async function submit(locale: typeof EN) {
  const user = userEvent.setup();
  render(
    <TestIntlProvider locale={locale.locale} messages={locale.messages}>
      <SignInForm />
    </TestIntlProvider>,
  );
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText(locale.password), "ada-password-123");
  await user.click(screen.getByRole("button", { name: locale.submit }));
  return user;
}

describe("SignInForm when the email is not verified", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the Polish confirm-email text and a send-again button", async () => {
    mockSignIn.mockResolvedValue(NOT_VERIFIED_ERROR);

    await submit(PL);

    await waitFor(() => expect(shownText()).toContain(PL.notVerified));
    expect(
      await screen.findByRole("button", { name: PL.resend }),
    ).toBeInTheDocument();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("shows the English confirm-email text and a send-again button", async () => {
    mockSignIn.mockResolvedValue(NOT_VERIFIED_ERROR);

    await submit(EN);

    await waitFor(() => expect(shownText()).toContain(EN.notVerified));
    expect(
      await screen.findByRole("button", { name: EN.resend }),
    ).toBeInTheDocument();
  });

  it("sending again asks for a new link for the typed address and answers with the neutral text", async () => {
    mockSignIn.mockResolvedValue(NOT_VERIFIED_ERROR);
    mockSendVerificationEmail.mockResolvedValue({
      data: { status: true },
      error: null,
    });
    const user = await submit(EN);

    await user.click(await screen.findByRole("button", { name: EN.resend }));

    await waitFor(() => expect(shownText()).toContain(EN.resent));
    expect(mockSendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(mockSendVerificationEmail.mock.calls[0]?.[0]).toMatchObject({
      email: "ada@example.com",
    });
  });

  it.each([
    [
      "a server error in English",
      EN,
      { status: 500, message: "raw server text" },
      ["Something went wrong. Please try again."],
    ],
    [
      "a server error in Polish",
      PL,
      { status: 500, message: "raw server text" },
      ["Wystąpił błąd. Spróbuj ponownie."],
    ],
    [
      "a known code",
      EN,
      {
        status: 403,
        code: "PASSWORD_SIGN_IN_DISABLED",
        message: "raw server text",
      },
      ["Password sign-in is turned off. Use a sign-in link."],
    ],
    [
      "too many requests in English",
      EN,
      { status: 429, message: "raw server text" },
      [
        "Something went wrong. Please try again.",
        "Too many attempts. Wait a minute and try again.",
      ],
    ],
    [
      "too many requests in Polish",
      PL,
      { status: 429, message: "raw server text" },
      [
        "Wystąpił błąd. Spróbuj ponownie.",
        "Zbyt wiele prób. Odczekaj minutę i spróbuj ponownie.",
      ],
    ],
  ])(
    "tells that sending again was refused: %s",
    async (_case, texts, error, answers) => {
      mockSignIn.mockResolvedValue(NOT_VERIFIED_ERROR);
      mockSendVerificationEmail.mockResolvedValue({
        data: null,
        error: { statusText: "x", ...error },
      });
      const user = await submit(texts);

      const resend = await screen.findByRole("button", { name: texts.resend });
      await user.click(resend);

      await waitFor(() => expect(resend).toBeEnabled());
      expect(shownText()).not.toContain(texts.resent);
      expect(toastSpies.success).not.toHaveBeenCalled();
      expect(toastSpies.error).toHaveBeenCalledTimes(1);
      expect(answers).toContain(toastSpies.error.mock.calls[0]?.[0]);
    },
  );

  it("shows no send-again button for a wrong password", async () => {
    mockSignIn.mockResolvedValue(WRONG_PASSWORD_ERROR);

    await submit(EN);

    await waitFor(() => expect(toastSpies.error).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: EN.resend })).toBeNull();
    expect(shownText()).not.toContain(EN.notVerified);
  });

  it("hides the send-again button when the next submit fails with a wrong password", async () => {
    mockSignIn.mockResolvedValueOnce(NOT_VERIFIED_ERROR);
    mockSignIn.mockResolvedValueOnce(WRONG_PASSWORD_ERROR);
    const user = await submit(EN);
    await screen.findByRole("button", { name: EN.resend });

    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() => expect(toastSpies.error).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: EN.resend })).toBeNull();
  });

  it("disables the send-again button while the request is in flight and enables it after", async () => {
    mockSignIn.mockResolvedValue(NOT_VERIFIED_ERROR);
    let finish: (value: unknown) => void = () => undefined;
    mockSendVerificationEmail.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const user = await submit(EN);
    const button = await screen.findByRole("button", { name: EN.resend });
    expect(button).toBeEnabled();

    await user.click(button);

    await waitFor(() => expect(button).toBeDisabled());
    finish({ data: { status: true }, error: null });
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("shows the connection error when sending again fails with a network error", async () => {
    mockSignIn.mockResolvedValue(NOT_VERIFIED_ERROR);
    mockSendVerificationEmail.mockRejectedValue(
      new TypeError("Failed to fetch"),
    );
    const user = await submit(EN);

    await user.click(await screen.findByRole("button", { name: EN.resend }));

    await waitFor(() =>
      expect(toastSpies.error).toHaveBeenCalledWith(
        "Connection error. Please try again.",
      ),
    );
    expect(toastSpies.success).not.toHaveBeenCalled();
  });
});
