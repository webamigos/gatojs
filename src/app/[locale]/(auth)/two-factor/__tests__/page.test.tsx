import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";

const { state, mockVerifyTotp, mockNavigate } = vi.hoisted(() => ({
  state: { config: {} as Record<string, unknown>, locale: "en" as "en" | "pl" },
  mockVerifyTotp: vi.fn(),
  mockNavigate: vi.fn(),
}));

vi.mock("@/gato.config", () => ({
  get default() {
    return state.config;
  },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    twoFactor: { verifyTotp: mockVerifyTotp, verifyBackupCode: vi.fn() },
  },
}));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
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
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const auth = {
    en: (await import("@/features/auth/i18n/en.json")).default,
    pl: (await import("@/features/auth/i18n/pl.json")).default,
  };
  return {
    setRequestLocale: vi.fn(),
    getLocale: vi.fn(async () => state.locale),
    getTranslations: vi.fn(async () =>
      createTranslator({
        locale: state.locale,
        messages: { auth: auth[state.locale] },
        namespace: "auth",
      }),
    ),
  };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import TwoFactorPage from "../page";

async function openPage(
  searchParams: Record<string, string | string[]>,
  locale: "en" | "pl" = "en",
): Promise<void> {
  state.locale = locale;
  const page = await TwoFactorPage({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(searchParams),
  });
  const messages =
    locale === "en" ? { ...coreEn, auth: authEn } : { ...corePl, auth: authPl };
  render(
    <TestIntlProvider locale={locale} messages={messages}>
      {page}
    </TestIntlProvider>,
  );
}

async function sendCorrectCode(): Promise<void> {
  const user = userEvent.setup();
  await user.type(
    screen.getByRole("textbox", { name: "Code from the app" }),
    "559145",
  );
  await user.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
}

beforeEach(() => {
  vi.clearAllMocks();
  state.config = { auth: { twoFactor: true } };
  mockVerifyTotp.mockResolvedValue({
    data: { token: "t-1", user: { id: "user-anna" } },
    error: null,
  });
});

describe("two-factor code page", () => {
  it.each([
    ["no auth settings", {}],
    ["the setting off", { auth: { twoFactor: false } }],
    ["only the magic link on", { auth: { magicLink: true } }],
  ])("answers 404 with %s", async (_case, config) => {
    state.config = config;

    await expect(openPage({ next: "/invoices" })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
  });

  it.each([
    ["en", "Enter the code from your app", "Code from the app"],
    ["pl", "Podaj kod z aplikacji", "Kod z aplikacji"],
  ] as const)("asks for the code in %s", async (locale, title, label) => {
    await openPage({}, locale);

    expect(screen.getByText(title)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: label })).toBeInTheDocument();
  });

  it.each([
    [{ next: "/invoices" }, "/invoices"],
    [
      {
        method: "magic-link",
        next: "/invoices?page=2",
        error: "SECOND_FACTOR_REQUIRED",
      },
      "/invoices?page=2",
    ],
    [{ next: ["/invoices", "//evil.example"] }, "/invoices"],
    [{ next: ["//evil.example", "/invoices"] }, "/dashboard"],
    [{ next: "//evil.example" }, "/dashboard"],
    [{}, "/dashboard"],
  ] as [Record<string, string | string[]>, string][])(
    "with the query %j a correct code goes to %s",
    async (query, address) => {
      await openPage(query);

      await sendCorrectCode();

      expect(mockNavigate.mock.calls).toEqual([[address]]);
    },
  );
});
