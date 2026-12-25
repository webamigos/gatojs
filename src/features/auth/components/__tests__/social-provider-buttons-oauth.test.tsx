import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";

const { mockSocial, mockNavigate, mockToastError } = vi.hoisted(() => ({
  mockSocial: vi.fn(),
  mockNavigate: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signIn: { social: mockSocial } },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/i18n/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/routing")>()),
  useRouter: () => ({ push: mockNavigate, replace: mockNavigate }),
}));
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));

import { SocialProviderButtons } from "../social-provider-buttons";

const SIGNED_QUERY =
  "?client_id=client-1&scope=files%3Aread&ba_param=client_id&ba_param=scope&sig=s-1";
const EXPIRED =
  "This connection request expired. Start the connection again from your AI app.";
const INVALID_SIGNATURE = {
  data: null,
  error: {
    error: "invalid_signature",
    status: 400,
    statusText: "Bad Request",
  },
};

async function continueWithGoogleAt(search: string): Promise<void> {
  window.history.replaceState(null, "", `/en/sign-in${search}`);
  render(
    <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
      <SocialProviderButtons
        providers={[{ id: "google", label: "Google" }]}
        mode="sign-in"
        locale="en"
      />
    </TestIntlProvider>,
  );
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Continue with Google" }));
  await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("SocialProviderButtons during an OAuth request", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("leaves the way to the provider to the auth client", async () => {
    mockSocial.mockResolvedValue({
      data: { redirect: true, url: "https://accounts.google.example/auth" },
      error: null,
    });

    await continueWithGoogleAt(SIGNED_QUERY);

    expect(mockNavigate.mock.calls).toEqual([]);
    expect(mockToastError.mock.calls).toEqual([]);
    expect(window.location.search).toBe(
      "?client_id=client-1&scope=files%3Aread&ba_param=client_id&ba_param=scope&sig=s-1",
    );
  });

  it("says that the request expired and links to a sign-in without the query", async () => {
    mockSocial.mockResolvedValue(INVALID_SIGNATURE);

    await continueWithGoogleAt(SIGNED_QUERY);

    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(EXPIRED)).toBeInTheDocument();
    expect(
      within(alert).getByRole("link", { name: "Sign in without connecting" }),
    ).toHaveAttribute("href", "/en/sign-in");
    expect(mockToastError.mock.calls).toEqual([]);
  });

  it("drops the expired message while the next attempt is pending", async () => {
    mockSocial.mockResolvedValueOnce(INVALID_SIGNATURE);
    mockSocial.mockReturnValueOnce(new Promise(() => undefined));
    await continueWithGoogleAt(SIGNED_QUERY);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This connection request expired. Start the connection again from your AI app.",
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Continue with Google" }));

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Sign in without connecting" }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ["the same answer without an OAuth request", "", INVALID_SIGNATURE],
    [
      "another error on the signed address",
      SIGNED_QUERY,
      {
        data: null,
        error: { status: 500, statusText: "Internal Server Error" },
      },
    ],
  ])("keeps the usual text for %s", async (_case, search, answer) => {
    mockSocial.mockResolvedValue(answer);

    await continueWithGoogleAt(search);

    expect(mockToastError.mock.calls).toEqual([
      [
        "Could not sign in with the external provider. Try again or use your password.",
      ],
    ]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
