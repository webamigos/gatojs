import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import authPl from "../../i18n/pl.json";
import authEn from "../../i18n/en.json";

const { mockSignUp, toastSpies } = vi.hoisted(() => ({
  mockSignUp: vi.fn(),
  toastSpies: {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock("@/gato.config", () => ({
  default: { auth: { emailVerification: "required" } },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signUp: { email: mockSignUp } },
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: toastSpies }));

import { SignUpForm } from "../sign-up-form";

const EN = {
  locale: "en",
  messages: { ...coreEn, auth: authEn },
  name: "Full name",
  password: "Password",
  submit: "Sign up",
  sent: "We sent a confirmation link to ada@example.com. Open it to finish signing up.",
  created: "Account created. Please sign in.",
};
const PL = {
  locale: "pl",
  messages: { ...corePl, auth: authPl },
  name: "Imię i nazwisko",
  password: "Hasło",
  submit: "Zarejestruj się",
  sent: "Wysłaliśmy link potwierdzający na adres ada@example.com. Otwórz go, aby dokończyć rejestrację.",
  created: "Konto zostało utworzone. Zaloguj się.",
};

function shownText(): string {
  return [
    document.body.textContent ?? "",
    ...Object.values(toastSpies).flatMap((spy) =>
      spy.mock.calls.map((call) => String(call[0])),
    ),
  ].join("\n");
}

async function signUp(locale: typeof EN) {
  const user = userEvent.setup();
  render(
    <TestIntlProvider locale={locale.locale} messages={locale.messages}>
      <SignUpForm signupFields={[]} />
    </TestIntlProvider>,
  );
  await user.type(screen.getByLabelText(locale.name), "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText(locale.password), "ada-password-123");
  await user.click(screen.getByRole("button", { name: locale.submit }));
}

describe("SignUpForm success with auth.emailVerification required", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignUp.mockResolvedValue({
      data: { token: null, user: { id: "user-1" } },
      error: null,
    });
  });

  it("tells the user in English where the confirmation link went", async () => {
    await signUp(EN);

    await waitFor(() => expect(shownText()).toContain(EN.sent));
    expect(shownText()).not.toContain(EN.created);
  });

  it("tells the user in Polish where the confirmation link went", async () => {
    await signUp(PL);

    await waitFor(() => expect(shownText()).toContain(PL.sent));
    expect(shownText()).not.toContain(PL.created);
  });
});
