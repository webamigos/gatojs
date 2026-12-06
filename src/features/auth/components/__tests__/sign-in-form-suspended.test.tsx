import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import authPl from "../../i18n/pl.json";
import authEn from "../../i18n/en.json";

const { mockSignIn, mockPush, mockToastError } = vi.hoisted(() => ({
  mockSignIn: vi.fn(),
  mockPush: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signIn: { email: mockSignIn } },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockPush }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));

import { SignInForm } from "../sign-in-form";

const LOCALES = [
  {
    locale: "pl",
    messages: { ...corePl, auth: authPl },
    email: "Email",
    password: "Hasło",
    submit: "Zaloguj się",
    suspended: "Twoje konto jest zawieszone. Skontaktuj się z administratorem.",
    generic: "Nie udało się zalogować",
    connection: "Wystąpił błąd połączenia. Spróbuj ponownie.",
  },
  {
    locale: "en",
    messages: { ...coreEn, auth: authEn },
    email: "Email",
    password: "Password",
    submit: "Sign in",
    suspended: "Your account is suspended. Contact an administrator.",
    generic: "Could not sign in",
    connection: "Connection error. Please try again.",
  },
];

async function submitForm(
  locale: (typeof LOCALES)[number],
  result: unknown,
): Promise<void> {
  if (result instanceof Error) {
    mockSignIn.mockRejectedValue(result);
  } else {
    mockSignIn.mockResolvedValue(result);
  }
  const user = userEvent.setup();
  render(
    <TestIntlProvider locale={locale.locale} messages={locale.messages}>
      <SignInForm />
    </TestIntlProvider>,
  );
  await user.type(screen.getByLabelText(locale.email), "test@example.com");
  await user.type(screen.getByLabelText(locale.password), "password123");
  await user.click(screen.getByRole("button", { name: locale.submit }));
}

describe.each(LOCALES)("SignInForm suspended user ($locale)", (locale) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the suspended text once and does not redirect on BANNED_USER", async () => {
    await submitForm(locale, {
      data: null,
      error: {
        code: "BANNED_USER",
        message: "x",
        status: 403,
        statusText: "Forbidden",
      },
    });

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    expect(mockToastError).toHaveBeenCalledWith(locale.suspended);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("shows the generic sign-in error for INVALID_EMAIL_OR_PASSWORD", async () => {
    await submitForm(locale, {
      data: null,
      error: {
        code: "INVALID_EMAIL_OR_PASSWORD",
        message: "Invalid email or password",
        status: 401,
        statusText: "Unauthorized",
      },
    });

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    expect(mockToastError).toHaveBeenCalledWith(locale.generic);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("shows the generic sign-in error when the error has no code", async () => {
    await submitForm(locale, {
      data: null,
      error: { status: 500, statusText: "Server Error" },
    });

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    expect(mockToastError).toHaveBeenCalledWith(locale.generic);
  });

  it("shows the connection error when the request rejects", async () => {
    await submitForm(locale, new Error("network error"));

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    expect(mockToastError).toHaveBeenCalledWith(locale.connection);
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("redirects to /dashboard on success without an error toast", async () => {
    await submitForm(locale, { error: null, data: { user: { id: "u1" } } });

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/dashboard"));
    expect(mockToastError).not.toHaveBeenCalled();
  });
});
