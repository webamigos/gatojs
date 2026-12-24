import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderAuthForm } from "./helpers/render";

// WHY: the auth client keeps the fetch it finds when its module loads, so the stub has to be there first.
const { mockNavigate, mockFetch } = vi.hoisted(() => {
  const mockFetch = vi.fn();
  vi.stubGlobal("fetch", mockFetch);
  return { mockNavigate: vi.fn(), mockFetch };
});

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockNavigate, replace: mockNavigate }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { SignInForm } from "../sign-in-form";

const assign = vi.fn();

async function signInAt(pathname: string, search: string): Promise<void> {
  vi.stubGlobal("location", {
    ...window.location,
    origin: "http://localhost:3000",
    href: `http://localhost:3000${pathname}${search}`,
    pathname,
    search,
    assign,
  });
  const user = userEvent.setup();
  renderAuthForm(
    <SignInForm next={new URLSearchParams(search).get("next") ?? undefined} />,
  );
  await user.type(screen.getByLabelText("Email"), "anna@example.com");
  await user.type(screen.getByLabelText("Hasło"), "Password-123");
  await user.click(screen.getByRole("button", { name: "Zaloguj się" }));
  await waitFor(() => expect(assign).toHaveBeenCalled());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("SignInForm with the real auth client and a user with the factor on", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockImplementation(async () =>
      Response.json({ twoFactorRedirect: true, twoFactorMethods: ["totp"] }),
    );
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [
      "/sign-in",
      "?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1",
      "/two-factor?client_id=c-1&scope=files%3Aread&ba_param=a&ba_param=b&sig=s-1",
    ],
    ["/en/sign-in", "?next=%2Finvoices", "/en/two-factor?next=%2Finvoices"],
    [
      "/en/sign-in",
      "?provider=google&next=%2Finvoices%3Fpage%3D2&error=SECOND_FACTOR_REQUIRED",
      "/en/two-factor?provider=google&next=%2Finvoices%3Fpage%3D2&error=SECOND_FACTOR_REQUIRED",
    ],
    [
      "/sign-in",
      "?provider=google&next=%2F%2Fevil.example&error=SECOND_FACTOR_REQUIRED",
      "/two-factor?provider=google&error=SECOND_FACTOR_REQUIRED",
    ],
    [
      "/sign-in",
      "?client_id=c-1&email=anna%40example.com&password=Password-123&sig=s-1",
      "/two-factor?client_id=c-1&sig=s-1",
    ],
  ])(
    "leaves %s%s once, for the code page with the same query without typed values",
    async (pathname, search, codePage) => {
      await signInAt(pathname, search);

      expect(assign.mock.calls).toEqual([[codePage]]);
      expect(mockNavigate.mock.calls).toEqual([]);
    },
  );
});
