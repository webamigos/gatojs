import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockSignInEmail, mockSignInMagicLink, mockPush } = vi.hoisted(() => ({
  mockSignInEmail: vi.fn(),
  mockSignInMagicLink: vi.fn(),
  mockPush: vi.fn(),
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: mockSignInEmail, magicLink: mockSignInMagicLink },
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockPush }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { SignInForm, type SignInFormProps } from "../sign-in-form";

const PASSWORDS_OFF: SignInFormProps = {
  passwordEnabled: false,
  magicLink: { expiresInMinutes: 15 },
  signUpOpen: true,
};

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

beforeEach(() => {
  vi.clearAllMocks();
  mockSignInMagicLink.mockResolvedValue({ data: { status: true } });
  mockSignInEmail.mockResolvedValue({ data: {} });
});

describe("SignInForm with passwords off", () => {
  it("shows no password field, no forgot-password link and no sign-up link", () => {
    renderForm(PASSWORDS_OFF);

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.queryByText("Forgot your password?")).not.toBeInTheDocument();
    expect(screen.queryByText(/No account yet\?/)).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("describes the link instead of the account sign-in", () => {
    renderForm(PASSWORDS_OFF);

    expect(
      screen.getByText("Enter your email and we will send you a sign-in link."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Sign in to your account"),
    ).not.toBeInTheDocument();
  });

  it("shows the Polish description and button", () => {
    renderForm(PASSWORDS_OFF, "pl");

    expect(
      screen.getByText("Podaj adres e-mail, a wyślemy Ci link do logowania."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Wyślij mi link do logowania" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("lub")).not.toBeInTheDocument();
  });

  it("has the link button as its only button, in the primary style", () => {
    renderForm(PASSWORDS_OFF);

    expect(screen.getAllByRole("button")).toEqual([magicLinkButton()]);
    expect(magicLinkButton()).toHaveClass("bg-primary");
  });

  it("shows no divider", () => {
    renderForm(PASSWORDS_OFF);

    expect(screen.queryByText("or")).not.toBeInTheDocument();
  });

  it("requests one link and never a password sign-in when Enter is pressed", async () => {
    const user = userEvent.setup();
    renderForm(PASSWORDS_OFF);

    await user.type(screen.getByLabelText("Email"), "jan@example.com{Enter}");

    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();
    expect(mockSignInMagicLink).toHaveBeenCalledTimes(1);
    expect(mockSignInMagicLink).toHaveBeenCalledWith({
      email: "jan@example.com",
      callbackURL: "/dashboard",
    });
    expect(mockSignInEmail).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("requests one link when the button is clicked", async () => {
    const user = userEvent.setup();
    renderForm({ ...PASSWORDS_OFF, next: "/settings" });

    await user.type(screen.getByLabelText("Email"), "jan@example.com");
    await user.click(magicLinkButton());

    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();
    expect(mockSignInMagicLink).toHaveBeenCalledTimes(1);
    expect(mockSignInMagicLink).toHaveBeenCalledWith({
      email: "jan@example.com",
      callbackURL: "/settings",
    });
    expect(mockSignInEmail).not.toHaveBeenCalled();
  });

  it("requests one link when Enter is pressed again while sending", async () => {
    let resolveRequest: (value: unknown) => void = () => undefined;
    mockSignInMagicLink.mockReturnValue(
      new Promise((resolve) => {
        resolveRequest = resolve;
      }),
    );
    const user = userEvent.setup();
    renderForm(PASSWORDS_OFF);

    await user.type(screen.getByLabelText("Email"), "jan@example.com{Enter}");
    await screen.findByRole("button", { name: "Sending..." });
    await user.type(screen.getByLabelText("Email"), "{Enter}");

    expect(mockSignInMagicLink).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveRequest({ data: { status: true } });
    });
    expect(await screen.findByText("Check your inbox")).toBeInTheDocument();
  });

  it("asks for a valid email on Enter with an empty email and sends nothing", async () => {
    const user = userEvent.setup();
    renderForm(PASSWORDS_OFF);

    await user.type(screen.getByLabelText("Email"), "{Enter}");

    expect(
      await screen.findByText("Enter a valid email address"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Enter your password")).not.toBeInTheDocument();
    expect(mockSignInMagicLink).not.toHaveBeenCalled();
    expect(mockSignInEmail).not.toHaveBeenCalled();
  });

  it("sends nothing on Enter with a malformed email", async () => {
    const user = userEvent.setup();
    renderForm(PASSWORDS_OFF);

    await user.type(screen.getByLabelText("Email"), "not-an-email{Enter}");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(mockSignInMagicLink).not.toHaveBeenCalled();
    expect(mockSignInEmail).not.toHaveBeenCalled();
    expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
  });

  it("sends the prefilled email without typing", async () => {
    const user = userEvent.setup();
    renderForm({ ...PASSWORDS_OFF, email: "jan@example.com" });

    expect(screen.getByLabelText("Email")).toHaveValue("jan@example.com");
    await user.click(magicLinkButton());

    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalledTimes(1));
    expect(mockSignInMagicLink).toHaveBeenCalledWith({
      email: "jan@example.com",
      callbackURL: "/dashboard",
    });
  });

  it("leaves the email field empty without an email", () => {
    renderForm({ ...PASSWORDS_OFF, email: undefined });

    expect(screen.getByLabelText("Email")).toHaveValue("");
  });

  it("says the link works for 1 minute in the singular", async () => {
    const user = userEvent.setup();
    renderForm({ ...PASSWORDS_OFF, magicLink: { expiresInMinutes: 1 } });

    await user.type(screen.getByLabelText("Email"), "jan@example.com");
    await user.click(magicLinkButton());

    expect(
      await screen.findByText(
        "If jan@example.com can sign in here, a link is on its way. It works for 1 minute.",
      ),
    ).toBeInTheDocument();
  });
});

describe("SignInForm with passwords on", () => {
  it.each([
    ["passwordEnabled is absent", {}],
    ["passwordEnabled is true", { passwordEnabled: true }],
  ])("keeps the password form when %s", (_label, props) => {
    renderForm({
      ...props,
      magicLink: { expiresInMinutes: 15 },
      signUpOpen: true,
    });

    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByText("Forgot your password?")).toBeInTheDocument();
    expect(screen.getByText(/No account yet\?/)).toBeInTheDocument();
    expect(screen.getByText("Sign in to your account")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Enter your email and we will send you a sign-in link.",
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByText("or")).toBeInTheDocument();
    expect(magicLinkButton()).not.toHaveClass("bg-primary");
  });

  it("signs in with the prefilled email and the typed password on Enter", async () => {
    const user = userEvent.setup();
    renderForm({
      magicLink: { expiresInMinutes: 15 },
      email: "jan@example.com",
    });

    expect(screen.getByLabelText("Email")).toHaveValue("jan@example.com");
    await user.type(
      screen.getByLabelText("Password"),
      "secret-password{Enter}",
    );

    await waitFor(() => expect(mockSignInEmail).toHaveBeenCalledTimes(1));
    expect(mockSignInEmail).toHaveBeenCalledWith({
      email: "jan@example.com",
      password: "secret-password",
    });
    expect(mockSignInMagicLink).not.toHaveBeenCalled();
  });
});
