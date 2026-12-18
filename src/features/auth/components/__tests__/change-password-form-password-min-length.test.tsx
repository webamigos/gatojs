import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import usersEn from "@/features/users/i18n/en.json";
import usersPl from "@/features/users/i18n/pl.json";
import authPl from "../../i18n/pl.json";
import authEn from "../../i18n/en.json";

const { mockChangePassword } = vi.hoisted(() => ({
  mockChangePassword: vi.fn(),
}));

vi.mock("@/gato.config", () => ({
  default: { auth: { password: { minLength: 12 } } },
}));

vi.mock("@/features/auth/services/commands/change-password-command", () => ({
  changePasswordCommand: mockChangePassword,
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { ChangePasswordForm } from "../change-password-form";

const EN = { ...coreEn, auth: authEn, users: usersEn };
const PL = { ...corePl, auth: authPl, users: usersPl };

describe("ChangePasswordForm with auth.password.minLength 12", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the configured minimum in the English placeholder", () => {
    render(
      <TestIntlProvider locale="en" messages={EN}>
        <ChangePasswordForm />
      </TestIntlProvider>,
    );

    expect(
      screen.getByPlaceholderText("Min. 12 characters"),
    ).toBeInTheDocument();
  });

  it("shows the configured minimum in the Polish placeholder", () => {
    render(
      <TestIntlProvider locale="pl" messages={PL}>
        <ChangePasswordForm />
      </TestIntlProvider>,
    );

    expect(screen.getByPlaceholderText("Min. 12 znaków")).toBeInTheDocument();
  });

  it("refuses an 11-character new password with the configured minimum and does not call the command", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider locale="en" messages={EN}>
        <ChangePasswordForm />
      </TestIntlProvider>,
    );

    await user.type(screen.getByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), "elevenchars");
    await user.type(
      screen.getByLabelText("Confirm new password"),
      "elevenchars",
    );
    await user.click(screen.getByRole("button", { name: "Change password" }));

    expect(
      await screen.findByText("New password must be at least 12 characters"),
    ).toBeInTheDocument();
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  it("calls the command for a 12-character new password", async () => {
    mockChangePassword.mockResolvedValue({ success: true });
    const user = userEvent.setup();
    render(
      <TestIntlProvider locale="en" messages={EN}>
        <ChangePasswordForm />
      </TestIntlProvider>,
    );

    await user.type(screen.getByLabelText("Current password"), "old-password");
    await user.type(screen.getByLabelText("New password"), "twelve chars");
    await user.type(
      screen.getByLabelText("Confirm new password"),
      "twelve chars",
    );
    await user.click(screen.getByRole("button", { name: "Change password" }));

    await waitFor(() =>
      expect(mockChangePassword).toHaveBeenCalledWith(
        "old-password",
        "twelve chars",
      ),
    );
  });
});
