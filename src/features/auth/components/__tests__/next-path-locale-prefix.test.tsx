import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import authPl from "../../i18n/pl.json";

const { mockSignIn, mockVerifyTotp } = vi.hoisted(() => ({
  mockSignIn: vi.fn(),
  mockVerifyTotp: vi.fn(),
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: mockSignIn },
    twoFactor: { verifyTotp: mockVerifyTotp, verifyBackupCode: vi.fn() },
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { SignInForm } from "../sign-in-form";
import { TwoFactorForm } from "../two-factor-form";

type Locale = "en" | "pl";

const browserRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
} as unknown as NonNullable<React.ContextType<typeof AppRouterContext>>;

const TEXTS = {
  en: { password: "Password", submit: "Sign in", confirm: "Confirm" },
  pl: { password: "Hasło", submit: "Zaloguj się", confirm: "Potwierdź" },
};

const MESSAGES = {
  en: { ...coreEn, auth: authEn },
  pl: { ...corePl, auth: authPl },
};

function renderIn(locale: Locale, form: React.ReactNode) {
  render(
    <AppRouterContext.Provider value={browserRouter}>
      <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
        {form}
      </TestIntlProvider>
    </AppRouterContext.Provider>,
  );
  return userEvent.setup();
}

async function openedAddress(): Promise<unknown> {
  await waitFor(() => expect(browserRouter.push).toHaveBeenCalledTimes(1));
  return vi.mocked(browserRouter.push).mock.calls[0]?.[0];
}

async function afterPassword(locale: Locale, next: string): Promise<unknown> {
  const user = renderIn(locale, <SignInForm next={next} />);
  await user.type(screen.getByLabelText("Email"), "anna@example.com");
  await user.type(
    screen.getByLabelText(TEXTS[locale].password),
    "Password-123",
  );
  await user.click(screen.getByRole("button", { name: TEXTS[locale].submit }));
  return openedAddress();
}

async function afterCode(locale: Locale, next: string): Promise<unknown> {
  const user = renderIn(locale, <TwoFactorForm next={next} />);
  await user.type(screen.getByRole("textbox"), "559145");
  await user.click(screen.getByRole("button", { name: TEXTS[locale].confirm }));
  return openedAddress();
}

beforeEach(() => {
  vi.clearAllMocks();
  const accepted = {
    data: { token: "t-1", user: { id: "user-anna" } },
    error: null,
  };
  mockSignIn.mockResolvedValue(accepted);
  mockVerifyTotp.mockResolvedValue(accepted);
});

describe.each([
  ["the password", afterPassword],
  ["the code", afterCode],
])("the address opened after %s, with the app's own router", (_step, open) => {
  it.each([
    ["en", "/invoices?page=2", "/en/invoices?page=2"],
    ["en", "/en/invoices?page=2#top", "/en/invoices?page=2#top"],
    ["en", "/pl/invoices?page=2", "/pl/invoices?page=2"],
    ["en", "/en", "/en/dashboard"],
    ["en", "/pl", "/pl/dashboard"],
    ["en", "/english-course", "/en/english-course"],
    ["en", "/enough", "/en/enough"],
    ["en", "/plan", "/en/plan"],
    ["pl", "/invoices", "/invoices"],
    ["pl", "/en/invoices", "/en/invoices"],
    ["pl", "/en", "/en/dashboard"],
    ["pl", "/english-course", "/english-course"],
    ["pl", "/enough", "/enough"],
  ] as const)(
    "on the %s page next %s opens %s",
    async (locale, next, address) => {
      expect(await open(locale, next)).toBe(address);
    },
  );

  it.each([
    ["en", "/en//evil.example", "/en/dashboard"],
    ["en", "/pl//evil.example", "/en/dashboard"],
    ["en", "/en/\\evil.example", "/en/dashboard"],
    ["pl", "/en//evil.example", "/dashboard"],
    ["pl", "/pl//evil.example", "/dashboard"],
    ["pl", "/pl/\\evil.example", "/dashboard"],
  ] as const)(
    "on the %s page the hostile next %s opens %s",
    async (locale, next, address) => {
      expect(await open(locale, next)).toBe(address);
    },
  );
});
