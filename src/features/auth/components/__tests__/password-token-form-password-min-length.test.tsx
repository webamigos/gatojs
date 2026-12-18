import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockResetPassword } = vi.hoisted(() => ({
  mockResetPassword: vi.fn(),
}));

vi.mock("@/gato.config", () => ({
  default: { auth: { password: { minLength: 12 } } },
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { resetPassword: mockResetPassword },
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("token=valid-token-123"),
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { ResetPasswordForm } from "../reset-password-form";
import { SetPasswordForm } from "../set-password-form";

const EN = { ...coreEn, auth: authEn };
const PL = { ...corePl, auth: authPl };

describe.each([
  ["ResetPasswordForm", ResetPasswordForm],
  ["SetPasswordForm", SetPasswordForm],
])("%s with auth.password.minLength 12", (_name, Form) => {
  it("shows the English configured minimum for an 11-character password and does not reset", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider locale="en" messages={EN}>
        <Form />
      </TestIntlProvider>,
    );

    await user.type(screen.getByLabelText("New password"), "elevenchars");
    await user.type(screen.getByLabelText("Confirm password"), "elevenchars");
    await user.click(screen.getByRole("button", { name: "Save new password" }));

    expect(
      await screen.findByText("Password must be at least 12 characters"),
    ).toBeInTheDocument();
    expect(mockResetPassword).not.toHaveBeenCalled();
  });

  it("shows the Polish configured minimum for an 11-character password", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider locale="pl" messages={PL}>
        <Form />
      </TestIntlProvider>,
    );

    await user.type(screen.getByLabelText("Nowe hasło"), "elevenchars");
    await user.type(screen.getByLabelText("Powtórz hasło"), "elevenchars");
    await user.click(screen.getByRole("button", { name: "Zapisz nowe hasło" }));

    expect(
      await screen.findByText("Hasło musi mieć co najmniej 12 znaków"),
    ).toBeInTheDocument();
    expect(mockResetPassword).not.toHaveBeenCalled();
  });
});
