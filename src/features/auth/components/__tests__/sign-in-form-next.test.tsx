import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderAuthForm } from "./helpers/render";
import { AUTH_SUCCESS, AUTH_ERROR } from "./helpers/mocks";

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

import { SignInForm } from "../sign-in-form";

async function signInWith(next: string | undefined) {
  const user = userEvent.setup();
  renderAuthForm(<SignInForm next={next} />);
  await user.type(screen.getByLabelText("Email"), "invitee@example.com");
  await user.type(screen.getByLabelText("Hasło"), "password123");
  await user.click(screen.getByRole("button", { name: "Zaloguj się" }));
}

describe("SignInForm next parameter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignIn.mockResolvedValue(AUTH_SUCCESS);
  });

  it("returns to the invitation after a successful sign-in", async () => {
    await signInWith("/accept-invitation/inv-1");

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith("/accept-invitation/inv-1");
  });

  it("keeps a query string and hash of a local next path", async () => {
    await signInWith("/dashboard?tab=1#top");

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith("/dashboard?tab=1#top");
  });

  it.each([
    ["a protocol-relative url", "//evil.example"],
    ["an absolute https url", "https://evil.example"],
    ["a slash-backslash url", "/\\evil.example"],
    ["a javascript url", "javascript:alert(1)"],
    ["a relative path", "accept-invitation/inv-1"],
    ["an empty string", ""],
    ["a path with a control character", "/ok\nx"],
  ])("goes to /dashboard when next is %s", async (_label, next) => {
    await signInWith(next);

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith("/dashboard");
  });

  it("goes to /dashboard without next", async () => {
    await signInWith(undefined);

    await waitFor(() => expect(mockPush).toHaveBeenCalledTimes(1));
    expect(mockPush).toHaveBeenCalledWith("/dashboard");
  });

  it("does not navigate after a failed sign-in even with a valid next", async () => {
    mockSignIn.mockResolvedValue(AUTH_ERROR);

    await signInWith("/accept-invitation/inv-1");

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith("Nie udało się zalogować"),
    );
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("does not navigate when the sign-in request throws", async () => {
    mockSignIn.mockRejectedValue(new Error("network error"));

    await signInWith("/accept-invitation/inv-1");

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("does not sign in or navigate when the form is invalid", async () => {
    const user = userEvent.setup();
    renderAuthForm(<SignInForm next="/accept-invitation/inv-1" />);

    await user.click(screen.getByRole("button", { name: "Zaloguj się" }));

    expect(
      await screen.findByText("Podaj prawidłowy adres email"),
    ).toBeInTheDocument();
    expect(mockSignIn).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
