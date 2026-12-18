import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import authEn from "../../i18n/en.json";

const { mockSignUp } = vi.hoisted(() => ({ mockSignUp: vi.fn() }));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signUp: { email: mockSignUp } },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { SignUpForm } from "../sign-up-form";

async function submitWithName(name: string) {
  const user = userEvent.setup();
  render(
    <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
      <SignUpForm />
    </TestIntlProvider>,
  );
  if (name !== "") {
    await user.click(screen.getByLabelText("Full name"));
    await user.paste(name);
  }
  await user.type(screen.getByLabelText("Email"), "jan@example.com");
  await user.type(screen.getByLabelText("Password"), "password123");
  await user.click(screen.getByRole("button", { name: "Sign up" }));
}

describe("SignUpForm name limit", () => {
  beforeEach(() => {
    mockSignUp.mockReset();
  });

  it("shows the too-long message for a 101-character name and does not sign up", async () => {
    await submitWithName("a".repeat(101));

    expect(
      await screen.findByText("Use at most 100 characters for your name"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Enter your full name")).not.toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("still asks for a name when the name is empty", async () => {
    await submitWithName("");

    expect(await screen.findByText("Enter your full name")).toBeInTheDocument();
    expect(
      screen.queryByText("Use at most 100 characters for your name"),
    ).not.toBeInTheDocument();
  });
});
