import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import authPl from "../../i18n/pl.json";
import authEn from "../../i18n/en.json";

const { mockSignUp, mockToastError } = vi.hoisted(() => ({
  mockSignUp: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/gato.config", () => ({
  default: { auth: { password: { minLength: 12 } } },
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signUp: { email: mockSignUp } },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));

import { SignUpForm } from "../sign-up-form";

const EN = {
  locale: "en",
  messages: { ...coreEn, auth: authEn },
  name: "Full name",
  password: "Password",
  submit: "Sign up",
};
const PL = {
  locale: "pl",
  messages: { ...corePl, auth: authPl },
  name: "Imię i nazwisko",
  password: "Hasło",
  submit: "Zarejestruj się",
};

async function fillAndSubmit(locale: typeof EN, password: string) {
  const user = userEvent.setup();
  render(
    <TestIntlProvider locale={locale.locale} messages={locale.messages}>
      <SignUpForm />
    </TestIntlProvider>,
  );
  await user.type(screen.getByLabelText(locale.name), "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText(locale.password), password);
  await user.click(screen.getByRole("button", { name: locale.submit }));
}

describe("SignUpForm with auth.password.minLength 12", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the English minimum-length message for 11 characters and does not call sign-up", async () => {
    await fillAndSubmit(EN, "elevenchars");

    expect(
      await screen.findByText("Password must be at least 12 characters"),
    ).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("shows the Polish minimum-length message for 11 characters", async () => {
    await fillAndSubmit(PL, "elevenchars");

    expect(
      await screen.findByText("Hasło musi mieć co najmniej 12 znaków"),
    ).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("calls sign-up with a 12-character password and shows no length message", async () => {
    mockSignUp.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });

    await fillAndSubmit(EN, "twelve chars");

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp).toHaveBeenCalledWith({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "twelve chars",
    });
    expect(
      screen.queryByText("Password must be at least 12 characters"),
    ).not.toBeInTheDocument();
  });

  it("renders the configured minimum in a PASSWORD_TOO_SHORT server error toast", async () => {
    mockSignUp.mockResolvedValue({
      data: null,
      error: { code: "PASSWORD_TOO_SHORT", message: "Password too short" },
    });

    await fillAndSubmit(EN, "twelve chars");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Password must be at least 12 characters",
      ),
    );
  });

  it("renders the configured minimum in a Polish PASSWORD_TOO_SHORT server error toast", async () => {
    mockSignUp.mockResolvedValue({
      data: null,
      error: { code: "PASSWORD_TOO_SHORT", message: "Password too short" },
    });

    await fillAndSubmit(PL, "twelve chars");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Hasło musi mieć co najmniej 12 znaków",
      ),
    );
  });
});
