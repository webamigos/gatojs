import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockSignInEmail, mockSignInMagicLink, mockPush, mockToastError } =
  vi.hoisted(() => ({
    mockSignInEmail: vi.fn(),
    mockSignInMagicLink: vi.fn(),
    mockPush: vi.fn(),
    mockToastError: vi.fn(),
  }));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: mockSignInEmail, magicLink: mockSignInMagicLink },
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockPush }),
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));

import { SignInForm, type SignInFormProps } from "../sign-in-form";

const SENT_EN =
  "If jan@example.com can sign in here, a link is on its way. It works for 15 minutes.";

function renderForm(props: SignInFormProps, locale: "en" | "pl" = "en") {
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      <SignInForm {...props} />
    </TestIntlProvider>,
  );
}

function magicLinkButton() {
  return screen.getByRole("button", { name: "Email me a sign-in link" });
}

async function requestLink(props: SignInFormProps, email = "jan@example.com") {
  const user = userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
  });
  renderForm(props);
  await user.type(screen.getByLabelText("Email"), email);
  await user.click(magicLinkButton());
  return user;
}

describe("SignInForm without magic link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows no sign-in link button and no divider", () => {
    renderForm({});

    expect(
      screen.queryByRole("button", { name: "Email me a sign-in link" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("or")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });
});

describe("SignInForm field validity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks only the email as invalid when the email is empty", async () => {
    const user = userEvent.setup();
    renderForm({});

    await user.type(screen.getByLabelText("Password"), "secret-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByText("Enter a valid email address");
    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    expect(mockSignInEmail).not.toHaveBeenCalled();
  });

  it("marks only the password as invalid when the password is empty", async () => {
    const user = userEvent.setup();
    renderForm({});

    await user.type(screen.getByLabelText("Email"), "jan@example.com");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await screen.findByText("Enter your password");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("Email")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    expect(mockSignInEmail).not.toHaveBeenCalled();
  });
});

describe("SignInForm with magic link", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockSignInMagicLink.mockResolvedValue({ data: { status: true } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders the password form, then the divider, then the link button", () => {
    renderForm({ magicLink: { expiresInMinutes: 15 } });

    const password = screen.getByLabelText("Password");
    const passwordSubmit = screen.getByRole("button", { name: "Sign in" });
    const divider = screen.getByText("or");
    const linkButton = magicLinkButton();

    expect(
      password.compareDocumentPosition(passwordSubmit) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      passwordSubmit.compareDocumentPosition(divider) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      divider.compareDocumentPosition(linkButton) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("asks for a valid email and sends nothing when the email is empty", async () => {
    const user = userEvent.setup({
      advanceTimers: (ms) => vi.advanceTimersByTime(ms),
    });
    renderForm({ magicLink: { expiresInMinutes: 15 } });

    await user.click(magicLinkButton());

    expect(
      await screen.findByText("Enter a valid email address"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Enter your password")).not.toBeInTheDocument();
    expect(mockSignInMagicLink).not.toHaveBeenCalled();
    expect(mockSignInEmail).not.toHaveBeenCalled();
  });

  it("asks for a valid email and sends nothing for a malformed email", async () => {
    await requestLink({ magicLink: { expiresInMinutes: 15 } }, "not-an-email");

    expect(
      await screen.findByText("Enter a valid email address"),
    ).toBeInTheDocument();
    expect(mockSignInMagicLink).not.toHaveBeenCalled();
  });

  it("requests a link with only the email and the safe next path", async () => {
    await requestLink({
      magicLink: { expiresInMinutes: 15 },
      next: "/settings",
    });

    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalledTimes(1));
    expect(mockSignInMagicLink).toHaveBeenCalledWith({
      email: "jan@example.com",
      callbackURL: "/settings",
    });
    expect(mockSignInEmail).not.toHaveBeenCalled();
    expect(screen.queryByText("Enter your password")).not.toBeInTheDocument();
  });

  it.each([
    ["a protocol-relative url", "//evil.com"],
    ["an absolute url", "https://evil.com"],
    ["no next", undefined],
  ])("sends the home path as callbackURL for %s", async (_label, next) => {
    await requestLink({ magicLink: { expiresInMinutes: 15 }, next });

    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalledTimes(1));
    expect(mockSignInMagicLink).toHaveBeenCalledWith({
      email: "jan@example.com",
      callbackURL: "/dashboard",
    });
  });

  it("shows the neutral inbox state with a disabled resend countdown", async () => {
    await requestLink({ magicLink: { expiresInMinutes: 15 } });

    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();
    expect(screen.getByText(SENT_EN)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Send again in 60 s" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Use a different email" }),
    ).toBeEnabled();
    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
  });

  it("states the configured link lifetime", async () => {
    await requestLink({ magicLink: { expiresInMinutes: 5 } });

    expect(
      await screen.findByText(
        "If jan@example.com can sign in here, a link is on its way. It works for 5 minutes.",
      ),
    ).toBeInTheDocument();
  });

  it("counts the resend delay down and enables it after 60 seconds", async () => {
    await requestLink({ magicLink: { expiresInMinutes: 15 } });
    await screen.findByText("Check your inbox");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(
      screen.getByRole("button", { name: "Send again in 30 s" }),
    ).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_000);
    });
    expect(
      screen.queryByRole("button", { name: "Send again" }),
    ).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(screen.getByRole("button", { name: "Send again" })).toBeEnabled();
  });

  it("resends with the same arguments and restarts the countdown", async () => {
    const user = await requestLink({
      magicLink: { expiresInMinutes: 15 },
      next: "/settings",
    });
    await screen.findByText("Check your inbox");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    await user.click(screen.getByRole("button", { name: "Send again" }));

    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalledTimes(2));
    expect(mockSignInMagicLink).toHaveBeenNthCalledWith(2, {
      email: "jan@example.com",
      callbackURL: "/settings",
    });
    expect(
      await screen.findByRole("button", { name: "Send again in 60 s" }),
    ).toBeDisabled();
  });

  it("counts down one second per second after a resend", async () => {
    const user = await requestLink({ magicLink: { expiresInMinutes: 15 } });
    await screen.findByText("Check your inbox");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await user.click(screen.getByRole("button", { name: "Send again" }));
    await screen.findByRole("button", { name: "Send again in 60 s" });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(
      screen.getByRole("button", { name: "Send again in 30 s" }),
    ).toBeDisabled();
  });

  it("does not resend while the countdown runs", async () => {
    const user = await requestLink({ magicLink: { expiresInMinutes: 15 } });
    await screen.findByText("Check your inbox");

    await user.click(
      screen.getByRole("button", { name: "Send again in 60 s" }),
    );

    expect(mockSignInMagicLink).toHaveBeenCalledTimes(1);
  });

  it("goes back to the form with the email kept", async () => {
    const user = await requestLink({ magicLink: { expiresInMinutes: 15 } });
    await screen.findByText("Check your inbox");

    await user.click(
      screen.getByRole("button", { name: "Use a different email" }),
    );

    expect(screen.getByLabelText("Email")).toHaveValue("jan@example.com");
    expect(magicLinkButton()).toBeEnabled();
    expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
  });

  it("sends one request when the button is clicked twice during sending", async () => {
    let resolveRequest: (value: unknown) => void = () => undefined;
    mockSignInMagicLink.mockReturnValue(
      new Promise((resolve) => {
        resolveRequest = resolve;
      }),
    );
    const user = await requestLink({ magicLink: { expiresInMinutes: 15 } });

    const sending = await screen.findByRole("button", { name: "Sending..." });
    expect(sending).toBeDisabled();
    await user.click(sending);
    expect(mockSignInMagicLink).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRequest({ data: { status: true } });
    });
    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();
  });

  it("shows the rate-limit toast on 429 and keeps the form", async () => {
    mockSignInMagicLink.mockResolvedValue({
      data: null,
      error: { status: 429, statusText: "Too Many Requests" },
    });

    await requestLink({ magicLink: { expiresInMinutes: 15 } });

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Too many attempts. Wait a minute and try again.",
      ),
    );
    expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("jan@example.com");
    expect(magicLinkButton()).toBeEnabled();
  });

  it.each([
    ["a server error without a code", { status: 500, statusText: "Internal" }],
    [
      "an unknown error code",
      { status: 400, code: "SOMETHING_ELSE", message: "Something else" },
    ],
  ])(
    "shows the connection toast for %s and keeps the form",
    async (_label, error) => {
      mockSignInMagicLink.mockResolvedValue({ data: null, error });

      await requestLink({ magicLink: { expiresInMinutes: 15 } });

      await waitFor(() =>
        expect(mockToastError).toHaveBeenCalledWith(
          "Connection error. Please try again.",
        ),
      );
      expect(mockToastError).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
      expect(screen.getByLabelText("Email")).toHaveValue("jan@example.com");
      expect(magicLinkButton()).toBeEnabled();
    },
  );

  it("shows the impersonation text when the request is blocked while acting as another user", async () => {
    mockSignInMagicLink.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: "IMPERSONATION_BLOCKED",
        message: "Impersonation blocked",
      },
    });

    await requestLink({ magicLink: { expiresInMinutes: 15 } });

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Stop acting as another user before you use a sign-in link.",
      ),
    );
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("jan@example.com");
    expect(magicLinkButton()).toBeEnabled();
  });

  it("shows the connection toast when the request throws and keeps the form", async () => {
    mockSignInMagicLink.mockRejectedValue(new Error("network down"));

    await requestLink({ magicLink: { expiresInMinutes: 15 } });

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Connection error. Please try again.",
      ),
    );
    expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
    expect(magicLinkButton()).toBeEnabled();
  });

  it("does not sign in with the password when the link button is used", async () => {
    await requestLink({ magicLink: { expiresInMinutes: 15 } });

    await screen.findByText("Check your inbox");
    expect(mockSignInEmail).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe("SignInForm with magic link in Polish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignInMagicLink.mockResolvedValue({ data: { status: true } });
  });

  it("shows the Polish button and the plural minutes in the inbox text", async () => {
    const user = userEvent.setup();
    renderForm({ magicLink: { expiresInMinutes: 15 } }, "pl");

    expect(screen.getByText("lub")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Email"), "jan@example.com");
    await user.click(
      screen.getByRole("button", { name: "Wyślij mi link do logowania" }),
    );

    expect(await screen.findByText("Sprawdź skrzynkę")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Jeśli adres jan@example.com może się tu logować, wysłaliśmy na niego link. Link działa przez 15 minut.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Wyślij ponownie za 60 s" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Użyj innego adresu e-mail" }),
    ).toBeEnabled();
  });
});
