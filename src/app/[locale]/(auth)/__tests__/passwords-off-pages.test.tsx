import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";
import { TestIntlProvider } from "@/test/intl";

const INV_A = "11111111-1111-4111-8111-111111111111";

const { state, mockEnv, mockRedirect } = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown> },
  mockEnv: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: false },
  mockRedirect: vi.fn(),
}));

vi.mock("@/modules.generated", () => ({ moduleSlots: [] }));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/gato.config", () => ({
  get default() {
    return state.config;
  },
}));
vi.mock("@/server-registry.generated", () => ({
  get gatoConfig() {
    return state.config;
  },
}));
vi.mock("@/shared/lib/auth/client", () => ({ authClient: {} }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: mockRedirect,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/en",
  useParams: () => ({ locale: "en" }),
  useSearchParams: () => new URLSearchParams("token=x"),
}));

import ForgotPasswordPage from "../forgot-password/page";
import ResetPasswordPage from "../reset-password/page";
import SetPasswordPage from "../set-password/page";
import SignUpPage from "../sign-up/page";

type Search = Record<string, string | string[]>;
type PageFn = (props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Search>;
}) => Promise<ReactNode>;

interface PageCase {
  name: string;
  page: PageFn;
  search: Search;
  title: string;
}

const PASSWORDS_OFF = {
  auth: { magicLink: true, password: { enabled: false } },
};

const cases: PageCase[] = [
  {
    name: "forgot-password",
    page: ForgotPasswordPage as unknown as PageFn,
    search: {},
    title: "Reset password",
  },
  {
    name: "reset-password",
    page: ResetPasswordPage as unknown as PageFn,
    search: { token: "x" },
    title: "Set a new password",
  },
  {
    name: "set-password",
    page: SetPasswordPage as unknown as PageFn,
    search: { token: "x" },
    title: "Welcome",
  },
  {
    name: "sign-up",
    page: SignUpPage as unknown as PageFn,
    search: { invitationId: INV_A },
    title: "Create a new account",
  },
];

async function renderPage(
  page: PageFn,
  search: Search,
  locale: "en" | "pl" = "en",
) {
  const element = await page({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(search),
  });
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  return render(
    <TestIntlProvider locale={locale} messages={messages}>
      {element}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.config = {};
  mockEnv.AUTH_PUBLIC_SIGNUP = false;
  mockRedirect.mockImplementation((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`);
  });
});

describe("password pages with passwords off", () => {
  beforeEach(() => {
    state.config = PASSWORDS_OFF;
  });

  it.each(cases)(
    "/en/$name redirects to /en/sign-in",
    async ({ page, search }) => {
      await expect(renderPage(page, search)).rejects.toThrow("NEXT_REDIRECT");

      expect(mockRedirect).toHaveBeenCalledTimes(1);
      expect(mockRedirect.mock.calls[0]?.[0]).toBe("/en/sign-in");
    },
  );

  it.each(cases)(
    "/$name on the default locale redirects to /sign-in",
    async ({ page, search }) => {
      await expect(renderPage(page, search, "pl")).rejects.toThrow(
        "NEXT_REDIRECT",
      );

      expect(mockRedirect).toHaveBeenCalledTimes(1);
      expect(mockRedirect.mock.calls[0]?.[0]).toBe("/sign-in");
    },
  );

  it("sign-up redirects even when public sign-up is open", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = true;

    await expect(
      renderPage(SignUpPage as unknown as PageFn, {}),
    ).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect.mock.calls[0]?.[0]).toBe("/en/sign-in");
  });
});

describe.each([
  ["the default config", {}],
  ["magic link on", { auth: { magicLink: true } }],
  [
    "password.enabled true",
    { auth: { magicLink: true, password: { enabled: true } } },
  ],
])("password pages with passwords on: %s", (_label, config) => {
  it.each(cases)(
    "/en/$name renders its form",
    async ({ page, search, title }) => {
      state.config = config;

      await renderPage(page, search);

      expect(screen.getByText(title)).toBeInTheDocument();
      expect(mockRedirect).not.toHaveBeenCalled();
    },
  );
});

describe("sign-up page with passwords on and public sign-up closed", () => {
  it("still redirects to sign-in without an invitation", async () => {
    await expect(
      renderPage(SignUpPage as unknown as PageFn, {}),
    ).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledTimes(1);
    expect(mockRedirect.mock.calls[0]?.[0]).toBe("/en/sign-in");
  });
});
