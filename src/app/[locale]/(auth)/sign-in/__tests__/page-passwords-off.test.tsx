import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "@/features/auth/i18n/en.json";

const { gatoConfig } = vi.hoisted(() => ({
  gatoConfig: { auth: {} } as { auth: Record<string, unknown> },
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/modules.generated", () => ({ moduleSlots: [] }));
vi.mock("@/modules.data.generated", () => ({ modules: [] }));
vi.mock("@/gato.config", () => ({ default: gatoConfig }));
vi.mock("@/env", () => ({
  env: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: true },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: vi.fn(), social: vi.fn(), magicLink: vi.fn() },
  },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SignInPage from "../page";

const PASSWORDS_OFF = { magicLink: true, password: { enabled: false } };

async function renderPage(searchParams: Record<string, string | string[]>) {
  const page = await SignInPage({
    params: Promise.resolve({ locale: "en" }),
    searchParams: Promise.resolve(searchParams),
  });
  return render(
    <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
      {page}
    </TestIntlProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  gatoConfig.auth = {};
});

describe("sign-in page with passwords off", () => {
  it("shows only the email field and the sign-in link button", async () => {
    gatoConfig.auth = PASSWORDS_OFF;

    await renderPage({});

    expect(screen.getByLabelText("Email")).toHaveValue("");
    expect(
      screen.getByRole("button", { name: "Email me a sign-in link" }),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.queryByText("Forgot your password?")).not.toBeInTheDocument();
    expect(screen.queryByText(/No account yet\?/)).not.toBeInTheDocument();
  });
});

describe("sign-in page with passwords on", () => {
  it.each([
    ["password.enabled is absent", { magicLink: true }],
    [
      "password.enabled is true",
      { magicLink: true, password: { enabled: true } },
    ],
    ["auth is empty", {}],
  ])("keeps the password form when %s", async (_label, auth) => {
    gatoConfig.auth = auth;

    await renderPage({});

    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByText("Forgot your password?")).toBeInTheDocument();
    expect(screen.getByText(/No account yet\?/)).toBeInTheDocument();
    expect(screen.getByText("Sign in to your account")).toBeInTheDocument();
  });
});

describe.each([
  ["passwords off", PASSWORDS_OFF],
  ["passwords on with magic link", { magicLink: true }],
  ["passwords on without magic link", {}],
])("sign-in page email query: %s", (_label, auth) => {
  beforeEach(() => {
    gatoConfig.auth = auth;
  });

  it("prefills the email field from ?email=", async () => {
    await renderPage({ email: "jan@example.com" });

    expect(screen.getByLabelText("Email")).toHaveValue("jan@example.com");
  });

  it("uses the first value when ?email= is repeated", async () => {
    await renderPage({ email: ["first@example.com", "second@example.com"] });

    expect(screen.getByLabelText("Email")).toHaveValue("first@example.com");
  });

  it("leaves the email field empty without ?email=", async () => {
    await renderPage({});

    expect(screen.getByLabelText("Email")).toHaveValue("");
  });
});
