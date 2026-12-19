import type { ComponentType, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import { authMessages } from "@/features/auth/components/__tests__/helpers/messages";
import { resolveSlots } from "@/features/auth/__tests__/helpers/resolve-slots";

const INV_A = "11111111-1111-4111-8111-111111111111";

const { overrides, mockEnv, mockSearch } = vi.hoisted(() => ({
  overrides: new Map<string, unknown>(),
  mockEnv: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: true },
  mockSearch: vi.fn(),
}));

vi.mock("@/modules.client.generated", () => ({
  clientComponentOverrides: overrides,
  clientModules: [],
  signupFields: [],
}));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));
vi.mock("@/modules.generated", () => ({ moduleSlots: [] }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/auth/client", () => ({ authClient: {} }));
vi.mock("next/navigation", () => ({ useSearchParams: mockSearch }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SignInPage from "../sign-in/page";
import SignUpPage from "../sign-up/page";
import ForgotPasswordPage from "../forgot-password/page";
import ResetPasswordPage from "../reset-password/page";

type Search = Record<string, string | string[]>;
type PageFn = (props: unknown) => Promise<unknown>;

interface HandleCase {
  handle: string;
  page: PageFn;
  coreText: string;
  search: Search;
}

const cases: HandleCase[] = [
  {
    handle: "auth.sign-in-form",
    page: SignInPage as unknown as PageFn,
    coreText: "Logowanie",
    search: { next: "/users" },
  },
  {
    handle: "auth.sign-up-form",
    page: SignUpPage as unknown as PageFn,
    coreText: "Rejestracja",
    search: { invitationId: INV_A },
  },
  {
    handle: "auth.forgot-password-form",
    page: ForgotPasswordPage as unknown as PageFn,
    coreText: "Resetowanie hasła",
    search: {},
  },
  {
    handle: "auth.reset-password-form",
    page: ResetPasswordPage as unknown as PageFn,
    coreText: "Ustaw nowe hasło",
    search: { token: "tok-123" },
  },
];

function register(
  handle: string,
  mode: "replace" | "wrap",
  Component: ComponentType<never>,
) {
  const component = vi.fn(() => Promise.resolve({ default: Component }));
  overrides.set(handle, {
    handle,
    mode,
    component,
    source: "src/gato.components.ts",
  });
  return component;
}

async function renderPage(
  page: PageFn,
  search: Search,
  locale = "pl",
): Promise<void> {
  mockSearch.mockReturnValue(new URLSearchParams(search as never));
  const tree = await resolveSlots(
    (await page({
      params: Promise.resolve({ locale }),
      searchParams: Promise.resolve(search),
    })) as ReactNode,
  );
  render(
    <TestIntlProvider locale="pl" messages={authMessages}>
      {tree}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  overrides.clear();
  mockEnv.MULTI_ORG = false;
  mockEnv.AUTH_PUBLIC_SIGNUP = true;
});

describe.each(cases)("$handle on its page", (current) => {
  it("renders the core form when nothing overrides the handle", async () => {
    await renderPage(current.page, current.search);

    expect(screen.getByText(current.coreText)).toBeInTheDocument();
  });

  it("renders the core form when only another auth handle is overridden", async () => {
    const other = cases.find((entry) => entry.handle !== current.handle);
    register(other?.handle ?? "", "replace", () => <p>Other replacement</p>);

    await renderPage(current.page, current.search);

    expect(screen.getByText(current.coreText)).toBeInTheDocument();
    expect(screen.queryByText("Other replacement")).not.toBeInTheDocument();
  });

  it("a replacement renders instead of the core form", async () => {
    register(current.handle, "replace", () => <p>Custom form</p>);

    await renderPage(current.page, current.search);

    expect(await screen.findByText("Custom form")).toBeInTheDocument();
    expect(screen.queryByText(current.coreText)).not.toBeInTheDocument();
  });

  it("a wrapper renders the core form inside itself through Base", async () => {
    function Wrapper({ Base, ...props }: { Base: ComponentType<unknown> }) {
      return (
        <div data-testid="panel">
          <Base {...props} />
        </div>
      );
    }
    register(current.handle, "wrap", Wrapper as ComponentType<never>);

    await renderPage(current.page, current.search);

    const panel = await screen.findByTestId("panel");
    expect(within(panel).getByText(current.coreText)).toBeInTheDocument();
    expect(screen.getAllByText(current.coreText)).toHaveLength(1);
  });

  it("an override never receives the viewer prop", async () => {
    const seen = vi.fn();
    function Replacement(props: Record<string, unknown>) {
      seen(props);
      return <p>Custom form</p>;
    }
    register(current.handle, "replace", Replacement as ComponentType<never>);

    await renderPage(current.page, current.search);

    await screen.findByText("Custom form");
    expect(seen.mock.lastCall?.[0]).not.toHaveProperty("viewer");
  });
});

describe("handle props from the page", () => {
  function capture(handle: string, mode: "replace" | "wrap") {
    const seen = vi.fn();
    function Probe({
      Base,
      ...props
    }: Record<string, unknown> & { Base?: ComponentType<unknown> }) {
      seen(props);
      return (
        <div data-testid="probe">{Base === undefined ? null : <Base />}</div>
      );
    }
    register(handle, mode, Probe as ComponentType<never>);
    return seen;
  }

  it("the sign-in wrapper receives next from the URL and signUpOpen from the env", async () => {
    const seen = capture("auth.sign-in-form", "wrap");

    await renderPage(SignInPage as unknown as PageFn, { next: "/users" });

    await screen.findByTestId("probe");
    expect(seen.mock.lastCall?.[0]).toMatchObject({
      next: "/users",
      signUpOpen: true,
    });
  });

  it("the sign-in replacement sees signUpOpen false when public sign-up is off", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    const seen = capture("auth.sign-in-form", "replace");

    await renderPage(SignInPage as unknown as PageFn, {});

    await screen.findByTestId("probe");
    expect(seen.mock.lastCall?.[0]).toMatchObject({ signUpOpen: false });
    expect(seen.mock.lastCall?.[0]).toHaveProperty("next", undefined);
  });

  it("the sign-up replacement receives invitationId from the URL", async () => {
    const seen = capture("auth.sign-up-form", "replace");

    await renderPage(SignUpPage as unknown as PageFn, { invitationId: INV_A });

    await screen.findByTestId("probe");
    expect(seen.mock.lastCall?.[0]).toMatchObject({ invitationId: INV_A });
  });

  it("the sign-up replacement receives the first of a repeated invitationId", async () => {
    const seen = capture("auth.sign-up-form", "replace");

    await renderPage(SignUpPage as unknown as PageFn, {
      invitationId: [INV_A, "22222222-2222-4222-8222-222222222222"],
    });

    await screen.findByTestId("probe");
    expect(seen.mock.lastCall?.[0]).toMatchObject({ invitationId: INV_A });
  });

  it("the reset-password replacement receives the token from the URL", async () => {
    const seen = capture("auth.reset-password-form", "replace");

    await renderPage(ResetPasswordPage as unknown as PageFn, {
      token: "tok-123",
    });

    await screen.findByTestId("probe");
    expect(seen.mock.lastCall?.[0]).toMatchObject({ token: "tok-123" });
  });

  it.each([
    ["auth.sign-in-form", SignInPage],
    ["auth.sign-up-form", SignUpPage],
    ["auth.forgot-password-form", ForgotPasswordPage],
    ["auth.reset-password-form", ResetPasswordPage],
  ])("the %s override receives a slots prop", async (handle, page) => {
    const seen = capture(handle, "replace");

    await renderPage(page as unknown as PageFn, { token: "t" });

    await screen.findByTestId("probe");
    expect(seen.mock.lastCall?.[0]).toHaveProperty("slots");
  });
});

describe("a failing override", () => {
  it("falls back to the core sign-in form", async () => {
    register("auth.sign-in-form", "replace", () => {
      throw new Error("boom");
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await renderPage(SignInPage as unknown as PageFn, {});

    expect(await screen.findByText("Logowanie")).toBeInTheDocument();
    errorSpy.mockRestore();
  });
});
