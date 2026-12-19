import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import { signupFields as fixtureFields } from "@/test/fixtures/signup-module/signup";
import authEn from "../../i18n/en.json";

const { mockSocial, mockSignUp } = vi.hoisted(() => ({
  mockSocial: vi.fn(),
  mockSignUp: vi.fn(),
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { social: mockSocial, email: vi.fn() },
    signUp: { email: mockSignUp },
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import {
  AuthFormContextProvider,
  type AuthFormContextValue,
} from "../auth-form-context";
import { SignUpForm } from "../sign-up-form";
import { SocialProviderButtons } from "../social-provider-buttons";

const INV_A = "11111111-1111-4111-8111-111111111111";
const GOOGLE = "Continue with Google";
const messages = {
  ...coreEn,
  auth: authEn,
  fixture: {
    "company-label": "Company",
    "newsletter-label": "Send me news",
    "terms-label": "I accept the <terms>terms</terms>",
  },
};

function renderSignUpPage(invitationId?: string) {
  return render(
    <TestIntlProvider locale="en" messages={messages}>
      <SignUpForm
        invitationId={invitationId}
        signupFields={fixtureFields}
        slots={{
          methods: (
            <SocialProviderButtons
              providers={[{ id: "google", label: "Google" }]}
              mode="sign-up"
              invitationId={invitationId}
              locale="en"
            />
          ),
        }}
      />
    </TestIntlProvider>,
  );
}

function renderInContext(
  context: AuthFormContextValue,
  mode: "sign-in" | "sign-up",
  invitationId?: string,
) {
  return render(
    <TestIntlProvider locale="en" messages={messages}>
      <AuthFormContextProvider value={context}>
        <SocialProviderButtons
          providers={[{ id: "google", label: "Google" }]}
          mode={mode}
          invitationId={invitationId}
          locale="en"
        />
      </AuthFormContextProvider>
    </TestIntlProvider>,
  );
}

function termsCheckbox(): HTMLElement {
  return screen.getByRole("checkbox", { name: /I accept the/ });
}

describe("SocialProviderButtons on the sign-up page with module sign-up fields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSocial.mockResolvedValue({ data: {}, error: null });
    mockSignUp.mockResolvedValue({ data: {}, error: null });
  });

  it("sends the filled sign-up fields with the provider sign-up", async () => {
    const user = userEvent.setup();
    renderSignUpPage();

    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
    expect(mockSocial.mock.calls[0]?.[0]).toStrictEqual({
      provider: "google",
      callbackURL: "/en/dashboard",
      errorCallbackURL: "/en/sign-up?provider=google",
      requestSignUp: true,
      additionalData: {
        signupFields: { "fixture.company": "Acme", "fixture.terms": 2 },
      },
    });
  });

  it("sends the invitation id next to the sign-up fields", async () => {
    const user = userEvent.setup();
    renderSignUpPage(INV_A);

    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
    expect(mockSocial.mock.calls[0]?.[0].additionalData).toStrictEqual({
      invitationId: INV_A,
      signupFields: { "fixture.company": "Acme", "fixture.terms": 2 },
    });
  });

  it("does not start the provider sign-up and marks the consent invalid when it is not ticked", async () => {
    const user = userEvent.setup();
    renderSignUpPage();

    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() =>
      expect(termsCheckbox()).toHaveAttribute("aria-invalid", "true"),
    );
    expect(mockSocial).not.toHaveBeenCalled();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("does not start the provider sign-up when the required company is empty", async () => {
    const user = userEvent.setup();
    renderSignUpPage();

    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() =>
      expect(screen.getByLabelText("Company")).toHaveAttribute(
        "aria-invalid",
        "true",
      ),
    );
    expect(mockSocial).not.toHaveBeenCalled();
  });
});

describe("SocialProviderButtons with the auth form context", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSocial.mockResolvedValue({ data: {}, error: null });
  });

  it("does not call authClient.signIn.social when collectSignupFields returns null", async () => {
    const user = userEvent.setup();
    const collectSignupFields = vi.fn(async () => null);
    renderInContext(
      { mode: "sign-up", invitationId: INV_A, collectSignupFields },
      "sign-up",
      INV_A,
    );

    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() => expect(collectSignupFields).toHaveBeenCalled());
    expect(mockSocial).not.toHaveBeenCalled();
  });

  it("sends the collected values as signupFields in sign-up mode", async () => {
    const user = userEvent.setup();
    renderInContext(
      {
        mode: "sign-up",
        collectSignupFields: async () => ({
          "fixture.company": "Initech",
          "fixture.newsletter": true,
          "fixture.terms": 2,
        }),
      },
      "sign-up",
    );

    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
    expect(mockSocial.mock.calls[0]?.[0]).toStrictEqual({
      provider: "google",
      callbackURL: "/en/dashboard",
      errorCallbackURL: "/en/sign-up?provider=google",
      requestSignUp: true,
      additionalData: {
        signupFields: {
          "fixture.company": "Initech",
          "fixture.newsletter": true,
          "fixture.terms": 2,
        },
      },
    });
  });

  it("never sends signupFields in sign-in mode", async () => {
    const user = userEvent.setup();
    renderInContext(
      {
        mode: "sign-in",
        collectSignupFields: async () => ({
          "fixture.company": "Initech",
          "fixture.terms": 2,
        }),
      },
      "sign-in",
      INV_A,
    );

    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
    expect(mockSocial.mock.calls[0]?.[0]).toStrictEqual({
      provider: "google",
      callbackURL: "/en/dashboard",
      errorCallbackURL: "/en/sign-in?provider=google",
      requestSignUp: false,
      additionalData: {},
    });
  });

  it("starts a sign-in even when collectSignupFields would fail validation", async () => {
    const user = userEvent.setup();
    renderInContext(
      { mode: "sign-in", collectSignupFields: async () => null },
      "sign-in",
    );

    await user.click(screen.getByRole("button", { name: GOOGLE }));

    await waitFor(() => expect(mockSocial).toHaveBeenCalledTimes(1));
    expect(mockSocial.mock.calls[0]?.[0].additionalData).toStrictEqual({});
  });
});
