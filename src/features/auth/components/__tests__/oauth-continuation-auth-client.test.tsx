import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";

// WHY: the auth client keeps the fetch it finds when its module loads, so the stub has to be there first.
const { mockNavigate, mockFetch, mockToastError } = vi.hoisted(() => {
  const mockFetch = vi.fn();
  vi.stubGlobal("fetch", mockFetch);
  return { mockNavigate: vi.fn(), mockFetch, mockToastError: vi.fn() };
});

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/i18n/routing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/i18n/routing")>()),
  useRouter: () => ({
    push: mockNavigate,
    replace: mockNavigate,
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
}));
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));

import { SignInForm } from "../sign-in-form";
import { SocialProviderButtons } from "../social-provider-buttons";
import { TwoFactorForm } from "../two-factor-form";

const AUTHORIZE_QUERY =
  "?response_type=code&client_id=client-1&redirect_uri=http%3A%2F%2F127.0.0.1%3A4100%2Fcallback&code_challenge=c-2&code_challenge_method=S256&state=x%2By&exp=1766570000&ba_iat=1766569400000&ba_param=ba_iat&ba_param=ba_param&ba_param=client_id&ba_param=code_challenge&ba_param=state&sig=a%2Bb%2Fc%3D";

const left: string[] = [];
const requests: { path: string; search: string }[] = [];

function openAt(
  pathname: string,
  search: string,
  page: React.ReactElement,
): void {
  vi.stubGlobal("location", {
    origin: "http://localhost:3000",
    pathname,
    search,
    assign: (address: string) => left.push(address),
    replace: (address: string) => left.push(address),
    get href() {
      return `http://localhost:3000${pathname}${search}`;
    },
    set href(address: string) {
      left.push(address);
    },
  });
  render(
    <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
      {page}
    </TestIntlProvider>,
  );
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function signIn(): Promise<void> {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email"), "anna@example.com");
  await user.type(screen.getByLabelText("Password"), "Password-123");
  await user.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(requests).toHaveLength(1));
  await settle();
}

async function sendCode(): Promise<void> {
  const user = userEvent.setup();
  await user.type(screen.getByRole("textbox"), "559145");
  await user.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(requests).toHaveLength(1));
  await settle();
}

function answer(body: unknown, status = 200): void {
  mockFetch.mockImplementation(async (input: RequestInfo | URL) => {
    const address = input instanceof Request ? input.url : String(input);
    requests.push({
      path: new URL(address, "http://localhost:3000").pathname,
      search: window.location.search,
    });
    return Response.json(body, { status });
  });
}

beforeEach(() => {
  left.length = 0;
  requests.length = 0;
  mockNavigate.mockReset();
  mockToastError.mockReset();
  mockFetch.mockReset();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("an OAuth flow with the real auth client", () => {
  it("leaves the sign-in page once, for the address in the answer", async () => {
    answer({ redirect: true, url: "/oauth/consent?a=1" });
    openAt("/en/sign-in", AUTHORIZE_QUERY, <SignInForm next="/invoices" />);

    await signIn();

    expect(left).toEqual(["/oauth/consent?a=1"]);
    expect(mockNavigate.mock.calls).toEqual([]);
    expect(mockToastError.mock.calls).toEqual([]);
  });

  it("still has every repeated parameter in the address when the form is sent", async () => {
    answer({ redirect: false, user: { id: "user-anna" } });
    openAt("/en/sign-in", "?ba_param=a&ba_param=b&sig=x", <SignInForm />);

    await signIn();

    expect(requests).toEqual([
      {
        path: "/api/auth/sign-in/email",
        search: "?ba_param=a&ba_param=b&sig=x",
      },
    ]);
    expect(mockNavigate.mock.calls).toEqual([["/dashboard"]]);
  });

  it("recognizes the refusal of an expired request", async () => {
    answer({ error: "invalid_signature" }, 400);
    openAt("/en/sign-in", AUTHORIZE_QUERY, <SignInForm />);

    await signIn();

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "This connection request expired. Start the connection again from your AI app.",
    );
    expect(within(alert).getByRole("link")).toHaveAttribute(
      "href",
      "/en/sign-in",
    );
    expect(mockToastError.mock.calls).toEqual([]);
    expect(left).toEqual([]);
  });

  it("takes the signed query to the code page as it was written", async () => {
    answer({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
    openAt("/en/sign-in", AUTHORIZE_QUERY, <SignInForm />);

    await signIn();

    expect(left).toEqual([
      "/en/two-factor?response_type=code&client_id=client-1&redirect_uri=http%3A%2F%2F127.0.0.1%3A4100%2Fcallback&code_challenge=c-2&code_challenge_method=S256&state=x%2By&exp=1766570000&ba_iat=1766569400000&ba_param=ba_iat&ba_param=ba_param&ba_param=client_id&ba_param=code_challenge&ba_param=state&sig=a%2Bb%2Fc%3D",
    ]);
    expect(mockNavigate.mock.calls).toEqual([]);
  });

  it("offers the way back from the code page with the same signed query", () => {
    openAt("/en/two-factor", AUTHORIZE_QUERY, <TwoFactorForm />);

    expect(
      screen.getByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute(
      "href",
      "/en/sign-in?response_type=code&client_id=client-1&redirect_uri=http%3A%2F%2F127.0.0.1%3A4100%2Fcallback&code_challenge=c-2&code_challenge_method=S256&state=x%2By&exp=1766570000&ba_iat=1766569400000&ba_param=ba_iat&ba_param=ba_param&ba_param=client_id&ba_param=code_challenge&ba_param=state&sig=a%2Bb%2Fc%3D",
    );
  });

  it("leaves the code page once, for the address in the answer", async () => {
    answer({ redirect: true, url: "/oauth/consent?a=1" });
    openAt("/en/two-factor", AUTHORIZE_QUERY, <TwoFactorForm />);

    await sendCode();

    expect(requests).toEqual([
      {
        path: "/api/auth/two-factor/verify-totp",
        search: AUTHORIZE_QUERY,
      },
    ]);
    expect(left).toEqual(["/oauth/consent?a=1"]);
    expect(mockNavigate.mock.calls).toEqual([]);
  });

  it("starts a social sign-in from the signed address and goes only to the provider", async () => {
    answer({ redirect: true, url: "https://accounts.google.example/auth" });
    openAt(
      "/en/sign-in",
      AUTHORIZE_QUERY,
      <SocialProviderButtons
        providers={[{ id: "google", label: "Google" }]}
        mode="sign-in"
        locale="en"
      />,
    );

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Continue with Google" }));
    await waitFor(() => expect(requests).toHaveLength(1));
    await settle();

    expect(requests).toEqual([
      { path: "/api/auth/sign-in/social", search: AUTHORIZE_QUERY },
    ]);
    expect(left).toEqual(["https://accounts.google.example/auth"]);
    expect(mockNavigate.mock.calls).toEqual([]);
  });
});
