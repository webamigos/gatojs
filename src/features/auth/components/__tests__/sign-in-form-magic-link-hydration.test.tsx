import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";

const { mockSignInEmail, mockSignInMagicLink, mockToastError } = vi.hoisted(
  () => ({
    mockSignInEmail: vi.fn(),
    mockSignInMagicLink: vi.fn(),
    mockToastError: vi.fn(),
  }),
);

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: mockSignInEmail, magicLink: mockSignInMagicLink },
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));

import { SignInForm, type SignInFormProps } from "../sign-in-form";

const PASSWORDS_ON: SignInFormProps = { magicLink: { expiresInMinutes: 15 } };
const PASSWORDS_OFF: SignInFormProps = {
  passwordEnabled: false,
  magicLink: { expiresInMinutes: 15 },
};

function formOnPage(props: SignInFormProps) {
  return (
    <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
      <SignInForm {...props} />
    </TestIntlProvider>
  );
}

function hydrateWithTypedEmail(props: SignInFormProps, typedEmail: string) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  container.innerHTML = renderToString(formOnPage(props));
  const serverField = screen.getByLabelText<HTMLInputElement>("Email");
  serverField.value = typedEmail;

  const hydrationErrors: unknown[] = [];
  render(formOnPage(props), {
    container,
    hydrate: true,
    onRecoverableError: (error) => hydrationErrors.push(error),
  });

  expect(hydrationErrors).toEqual([]);
  expect(screen.getByLabelText("Email")).toBe(serverField);
  expect(serverField).toHaveValue(typedEmail);
}

function setupUser() {
  return userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
  });
}

function magicLinkButton() {
  return screen.getByRole("button", { name: "Email me a sign-in link" });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  mockSignInMagicLink.mockResolvedValue({ data: { status: true } });
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  ["with passwords on", PASSWORDS_ON],
  ["with passwords off", PASSWORDS_OFF],
])("SignInForm %s and an email entered before hydration", (_label, props) => {
  it("requests one link for the address in the field and names it", async () => {
    const user = setupUser();
    hydrateWithTypedEmail(props, "ann@example.com");

    await user.click(magicLinkButton());

    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalled());
    expect(mockSignInMagicLink.mock.calls).toEqual([
      [{ email: "ann@example.com", callbackURL: "/dashboard" }],
    ]);
    expect(
      await screen.findByText(
        "If ann@example.com can sign in here, a link is on its way. It works for 15 minutes.",
      ),
    ).toBeInTheDocument();
    expect(mockSignInEmail).not.toHaveBeenCalled();
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("requests the link for the entered address, not the one given by the page", async () => {
    const user = setupUser();
    hydrateWithTypedEmail(
      { ...props, email: "page@example.com" },
      "ann@example.com",
    );

    await user.click(magicLinkButton());

    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalled());
    expect(mockSignInMagicLink.mock.calls).toEqual([
      [{ email: "ann@example.com", callbackURL: "/dashboard" }],
    ]);
  });

  it("sends the link again to the address of the first request", async () => {
    const user = setupUser();
    hydrateWithTypedEmail(props, "ann@example.com");
    await user.click(magicLinkButton());
    await screen.findByText("Check your inbox");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });

    await user.click(screen.getByRole("button", { name: "Send again" }));

    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalledTimes(2));
    expect(mockSignInMagicLink.mock.calls).toEqual([
      [{ email: "ann@example.com", callbackURL: "/dashboard" }],
      [{ email: "ann@example.com", callbackURL: "/dashboard" }],
    ]);
  });

  it.each([
    ["an empty", ""],
    ["a malformed", "not-an-email"],
  ])(
    "shows the message under the field and sends nothing for %s address",
    async (_kind, typedEmail) => {
      const user = setupUser();
      hydrateWithTypedEmail(props, typedEmail);

      await user.click(magicLinkButton());

      expect(
        await screen.findByText("Enter a valid email address"),
      ).toBeInTheDocument();
      expect(screen.getByLabelText("Email")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      expect(mockSignInMagicLink).not.toHaveBeenCalled();
      expect(screen.queryByText("Check your inbox")).not.toBeInTheDocument();
    },
  );
});

describe.each([
  ["with passwords on", PASSWORDS_ON],
  ["with passwords off", PASSWORDS_OFF],
])("SignInForm %s and an address known to the form", (_label, props) => {
  it("requests a link for the address given by the page", async () => {
    const user = setupUser();
    render(formOnPage({ ...props, email: "ann@example.com" }));

    await user.click(magicLinkButton());

    expect(
      await screen.findByText(
        "If ann@example.com can sign in here, a link is on its way. It works for 15 minutes.",
      ),
    ).toBeInTheDocument();
    expect(mockSignInMagicLink.mock.calls).toEqual([
      [{ email: "ann@example.com", callbackURL: "/dashboard" }],
    ]);
  });

  it("requests the next link, and its resend, for the changed address", async () => {
    const user = setupUser();
    render(formOnPage(props));
    await user.type(screen.getByLabelText("Email"), "ann@example.com");
    await user.click(magicLinkButton());
    await user.click(
      await screen.findByRole("button", { name: "Use a different email" }),
    );

    await user.clear(screen.getByLabelText("Email"));
    await user.type(screen.getByLabelText("Email"), "bob@example.com");
    await user.click(magicLinkButton());

    expect(
      await screen.findByText(
        "If bob@example.com can sign in here, a link is on its way. It works for 15 minutes.",
      ),
    ).toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await user.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(mockSignInMagicLink).toHaveBeenCalledTimes(3));
    expect(mockSignInMagicLink.mock.calls).toEqual([
      [{ email: "ann@example.com", callbackURL: "/dashboard" }],
      [{ email: "bob@example.com", callbackURL: "/dashboard" }],
      [{ email: "bob@example.com", callbackURL: "/dashboard" }],
    ]);
  });
});
