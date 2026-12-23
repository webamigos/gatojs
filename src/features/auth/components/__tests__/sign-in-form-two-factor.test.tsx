import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderAuthForm } from "./helpers/render";

const { mockSignIn, mockNavigate, toastSpies } = vi.hoisted(() => ({
  mockSignIn: vi.fn(),
  mockNavigate: vi.fn(),
  toastSpies: {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signIn: { email: mockSignIn } },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockNavigate, replace: mockNavigate }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: toastSpies }));

import { SignInForm } from "../sign-in-form";

async function signInAndAnswer(data: Record<string, unknown>): Promise<void> {
  const request = Promise.withResolvers<unknown>();
  mockSignIn.mockReturnValue(request.promise);
  const user = userEvent.setup();
  renderAuthForm(<SignInForm next="/invoices" />);
  await user.type(screen.getByLabelText("Email"), "anna@example.com");
  await user.type(screen.getByLabelText("Hasło"), "Password-123");
  await user.click(screen.getByRole("button", { name: "Zaloguj się" }));
  await waitFor(() => expect(mockSignIn).toHaveBeenCalledTimes(1));
  await act(async () => {
    request.resolve({ data, error: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("SignInForm when the password needs a code", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("leaves the navigation to the auth client and shows no toast", async () => {
    await signInAndAnswer({
      twoFactorRedirect: true,
      twoFactorMethods: ["totp"],
    });

    expect(mockNavigate.mock.calls).toEqual([]);
    expect(Object.values(toastSpies).flatMap((spy) => spy.mock.calls)).toEqual(
      [],
    );
  });

  it.each([
    ["without the field", { user: { id: "user-1" } }],
    [
      "with twoFactorRedirect false",
      { user: { id: "user-1" }, twoFactorRedirect: false },
    ],
  ])("goes to next after an answer %s", async (_case, data) => {
    await signInAndAnswer(data);

    expect(mockNavigate.mock.calls).toEqual([["/invoices"]]);
  });
});
