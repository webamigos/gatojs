import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { z } from "zod";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import type { SignupFieldDefinition } from "@/shared/lib/modules/signup-fields";
import authEn from "../../i18n/en.json";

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

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { SignUpForm } from "../sign-up-form";

const MESSAGES = {
  ...coreEn,
  auth: authEn,
  x: {
    "age-label": "Age",
    "age-title": "Years",
    "age-required": "Age is required",
    "mail-label": "Contact email",
    "mail-required": "Contact email is required",
    "plain-label": "Plain",
    "note-label": "Note",
  },
};

const GENERIC_INVALID = "Check this field";

function renderForm(fields: readonly SignupFieldDefinition[]) {
  render(
    <TestIntlProvider locale="en" messages={MESSAGES}>
      <SignUpForm signupFields={fields} />
    </TestIntlProvider>,
  );
}

async function fillAccount(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Full name"), "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText("Password"), "password123");
}

async function submit(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Sign up" }));
}

describe("sign-up field required message", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the field's requiredMessage when a required field is submitted empty", async () => {
    const user = userEvent.setup();
    renderForm([
      {
        id: "x.age",
        kind: "text",
        label: "x.age-title",
        required: true,
        requiredMessage: "x.age-required",
      },
    ]);

    await fillAccount(user);
    await submit(user);

    expect(await screen.findByText("Age is required")).toBeInTheDocument();
    expect(screen.queryByText(GENERIC_INVALID)).not.toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("shows the generic text, not the requiredMessage, for a present but invalid value", async () => {
    const user = userEvent.setup();
    renderForm([
      {
        id: "x.mail",
        kind: "text",
        label: "x.mail-label",
        required: true,
        schema: z.string().email(),
        requiredMessage: "x.mail-required",
      },
    ]);

    await fillAccount(user);
    fireEvent.change(screen.getByLabelText("Contact email"), {
      target: { value: "not-an-email" },
    });
    await submit(user);

    expect(await screen.findByText(GENERIC_INVALID)).toBeInTheDocument();
    expect(
      screen.queryByText("Contact email is required"),
    ).not.toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("shows the generic text for a required field without requiredMessage submitted empty", async () => {
    const user = userEvent.setup();
    renderForm([
      {
        id: "x.plain",
        kind: "text",
        label: "x.plain-label",
        required: true,
      },
    ]);

    await fillAccount(user);
    await submit(user);

    expect(await screen.findByText(GENERIC_INVALID)).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("does not derive a message from a label ending in -label", async () => {
    const user = userEvent.setup();
    renderForm([
      {
        id: "x.age",
        kind: "text",
        label: "x.age-label",
        required: true,
      },
    ]);

    await fillAccount(user);
    await submit(user);

    expect(await screen.findByText(GENERIC_INVALID)).toBeInTheDocument();
    expect(screen.queryByText("Age is required")).not.toBeInTheDocument();
  });

  it("shows the generic text for an optional text field holding a control character", async () => {
    const user = userEvent.setup();
    renderForm([
      {
        id: "x.note",
        kind: "text",
        label: "x.note-label",
        required: false,
      },
    ]);

    await fillAccount(user);
    fireEvent.change(screen.getByLabelText("Note"), {
      target: { value: "bad\u0001value" },
    });
    await submit(user);

    await waitFor(() =>
      expect(screen.getByLabelText("Note")).toHaveAttribute(
        "aria-invalid",
        "true",
      ),
    );
    expect(screen.getByText(GENERIC_INVALID)).toBeInTheDocument();
    expect(mockSignUp).not.toHaveBeenCalled();
  });
});
