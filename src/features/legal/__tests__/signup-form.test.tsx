import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import authEn from "@/features/auth/i18n/en.json";
import authPl from "@/features/auth/i18n/pl.json";
import legalEn from "../i18n/en.json";
import legalPl from "../i18n/pl.json";

const { mockSignUp } = vi.hoisted(() => ({ mockSignUp: vi.fn() }));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signUp: { email: mockSignUp } },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const EN = {
  locale: "en",
  messages: { ...coreEn, auth: authEn, legal: legalEn },
  name: "Full name",
  password: "Password",
  submit: "Sign up",
};
const PL = {
  locale: "pl",
  messages: { ...corePl, auth: authPl, legal: legalPl },
  name: "Imię i nazwisko",
  password: "Hasło",
  submit: "Zarejestruj się",
};

async function renderFormWith(legalConfig: unknown, locale = EN) {
  vi.resetModules();
  vi.doMock("../legal.config", () => ({ legalConfig }));
  const { signupFields } = await import("../signup");
  const { SignUpForm } =
    await import("@/features/auth/components/sign-up-form");
  render(
    <TestIntlProvider locale={locale.locale} messages={locale.messages}>
      <SignUpForm signupFields={signupFields} />
    </TestIntlProvider>,
  );
}

const ENABLED = {
  cookieCategories: [],
  consentVersion: 1,
  termsVersion: 3,
  signupTermsAcceptance: true,
};

async function fillAccount(
  user: ReturnType<typeof userEvent.setup>,
  locale = EN,
) {
  await user.type(screen.getByLabelText(locale.name), "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText(locale.password), "password123");
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.doUnmock("../legal.config");
  vi.resetModules();
});

describe("sign-up form with the legal terms field", () => {
  it("shows no checkbox with the default config", async () => {
    await renderFormWith({ cookieCategories: [], consentVersion: 1 });

    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("renders the English terms checkbox unchecked with a link to /terms", async () => {
    await renderFormWith(ENABLED);

    expect(
      screen.getByRole("checkbox", { name: "I accept the terms of service" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("link", { name: "terms of service" }),
    ).toHaveAttribute("href", "/terms");
  });

  it("renders the Polish terms checkbox unchecked with a link to /terms", async () => {
    await renderFormWith(ENABLED, PL);

    expect(
      screen.getByRole("checkbox", { name: "Akceptuję regulamin" }),
    ).not.toBeChecked();
    expect(screen.getByRole("link", { name: "regulamin" })).toHaveAttribute(
      "href",
      "/terms",
    );
  });

  it("an unchecked submit shows the English required message and does not call authClient", async () => {
    const user = userEvent.setup();
    await renderFormWith(ENABLED);

    await fillAccount(user);
    await user.click(screen.getByRole("button", { name: EN.submit }));

    expect(
      await screen.findByText("Accept the terms of service to sign up"),
    ).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("an unchecked submit shows the Polish required message", async () => {
    const user = userEvent.setup();
    await renderFormWith(ENABLED, PL);

    await fillAccount(user, PL);
    await user.click(screen.getByRole("button", { name: PL.submit }));

    expect(
      await screen.findByText("Zaakceptuj regulamin, aby się zarejestrować"),
    ).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("a ticked box sends the configured version", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: {}, error: null });
    await renderFormWith(ENABLED);

    await fillAccount(user);
    await user.click(
      screen.getByRole("checkbox", { name: "I accept the terms of service" }),
    );
    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0]?.[0]).toMatchObject({
      signupFields: { "legal.terms": 3 },
    });
  });
});
