import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestIntlProvider } from "@/test/intl";
import corePl from "@/app/messages/pl.json";
import coreEn from "@/app/messages/en.json";
import { signupFields as fixtureFields } from "@/test/fixtures/signup-module/signup";
import type { SignupFieldDefinition } from "@/shared/lib/modules/signup-fields";
import authPl from "../../i18n/pl.json";
import authEn from "../../i18n/en.json";

const { mockSignUp, mockPush, mockToastError, collected } = vi.hoisted(() => ({
  mockSignUp: vi.fn(),
  mockPush: vi.fn(),
  mockToastError: vi.fn(),
  collected: [] as unknown[],
}));

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signUp: { email: mockSignUp } },
}));

vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: mockPush }),
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));

import { useAuthFormContext } from "../auth-form-context";
import { SignUpForm } from "../sign-up-form";

const EN = {
  locale: "en",
  messages: {
    ...coreEn,
    auth: authEn,
    fixture: {
      "company-label": "Company",
      "newsletter-label": "Send me news",
      "terms-label": "I accept the <terms>terms</terms>",
      "size-label": "Team size",
      "size-s": "Small team",
      "size-m": "Medium team",
      "source-label": "How did you find us",
      "source-help": "Optional, helps us improve",
      "region-label": "Region",
      "updates-label": "Product updates",
    },
  },
  name: "Full name",
  password: "Password",
  submit: "Sign up",
};

const PL = {
  locale: "pl",
  messages: {
    ...corePl,
    auth: authPl,
    fixture: {
      "company-label": "Firma",
      "newsletter-label": "Wysyłaj mi nowości",
      "terms-label": "Akceptuję <terms>regulamin</terms>",
      "size-label": "Wielkość zespołu",
      "size-s": "Mały zespół",
      "size-m": "Średni zespół",
      "source-label": "Skąd o nas wiesz",
      "source-help": "Opcjonalne, pomaga nam się poprawić",
      "region-label": "Region",
      "updates-label": "Nowości produktowe",
    },
  },
  name: "Imię i nazwisko",
  password: "Hasło",
  submit: "Zarejestruj się",
};

type Locale = typeof EN;

function ContextProbe() {
  const context = useAuthFormContext();
  return (
    <button
      type="button"
      onClick={async () => {
        collected.push({
          mode: context.mode,
          invitationId: context.invitationId,
          values: await context.collectSignupFields(),
        });
      }}
    >
      probe
    </button>
  );
}

function renderForm(
  locale: Locale = EN,
  props: {
    invitationId?: string;
    withProbe?: boolean;
    fields?: readonly SignupFieldDefinition[];
  } = {},
) {
  render(
    <TestIntlProvider locale={locale.locale} messages={locale.messages}>
      <SignUpForm
        invitationId={props.invitationId}
        signupFields={props.fields ?? fixtureFields}
        slots={props.withProbe ? { methods: <ContextProbe /> } : undefined}
      />
    </TestIntlProvider>,
  );
}

function termsCheckbox(locale: Locale = EN): HTMLElement {
  return screen.getByRole("checkbox", {
    name: locale === EN ? /I accept the/ : /Akceptuję/,
  });
}

async function fillAccount(
  user: ReturnType<typeof userEvent.setup>,
  locale: Locale = EN,
) {
  await user.type(screen.getByLabelText(locale.name), "Ada Lovelace");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText(locale.password), "password123");
}

describe("SignUpForm with the fixture sign-up fields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collected.length = 0;
  });

  it("renders the company input, the newsletter checkbox and the consent checkbox unchecked", () => {
    renderForm();

    expect(screen.getByLabelText("Company")).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Send me news" }),
    ).not.toBeChecked();
    expect(termsCheckbox()).not.toBeChecked();
  });

  it("renders the consent label's terms tag as a link to /terms", () => {
    renderForm();

    expect(screen.getByRole("link", { name: "terms" })).toHaveAttribute(
      "href",
      "/terms",
    );
  });

  it("renders the Polish consent label with its link", () => {
    renderForm(PL);

    expect(screen.getByRole("link", { name: "regulamin" })).toHaveAttribute(
      "href",
      "/terms",
    );
  });

  it("sends signupFields with the company and the consent version as a number", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: {}, error: null });
    renderForm();

    await fillAccount(user);
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0]?.[0]).toMatchObject({
      name: "Ada Lovelace",
      email: "ada@example.com",
      password: "password123",
      signupFields: { "fixture.company": "Acme", "fixture.terms": 2 },
    });
  });

  it("sends the invitation id next to the fields on an invitation sign-up", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: {}, error: null });
    renderForm(EN, { invitationId: "11111111-1111-4111-8111-111111111111" });

    await fillAccount(user);
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0]?.[0]).toMatchObject({
      invitationId: "11111111-1111-4111-8111-111111111111",
      signupFields: { "fixture.company": "Acme", "fixture.terms": 2 },
    });
  });

  it("does not call authClient and marks the consent invalid when it is not ticked", async () => {
    const user = userEvent.setup();
    renderForm();

    await fillAccount(user);
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() =>
      expect(termsCheckbox()).toHaveAttribute("aria-invalid", "true"),
    );
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("does not call authClient when the required company is empty", async () => {
    const user = userEvent.setup();
    renderForm();

    await fillAccount(user);
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() =>
      expect(screen.getByLabelText("Company")).toHaveAttribute(
        "aria-invalid",
        "true",
      ),
    );
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("shows Check this field under the company input for a server SIGNUP_FIELD_INVALID naming it", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "SIGNUP_FIELD_INVALID",
        message: "Invalid sign-up field",
        fieldId: "fixture.company",
      },
    });
    renderForm();

    await fillAccount(user);
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: EN.submit }));

    expect(await screen.findByText("Check this field")).toBeInTheDocument();
    expect(screen.getByLabelText("Company")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });

  it("shows Sprawdź to pole in pl for the same server refusal", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "SIGNUP_FIELD_INVALID",
        message: "Invalid sign-up field",
        fieldId: "fixture.company",
      },
    });
    renderForm(PL);

    await fillAccount(user, PL);
    await user.type(screen.getByLabelText("Firma"), "Acme");
    await user.click(termsCheckbox(PL));
    await user.click(screen.getByRole("button", { name: PL.submit }));

    expect(await screen.findByText("Sprawdź to pole")).toBeInTheDocument();
  });

  it("shows the outdated terms message under the consent for SIGNUP_CONSENT_OUTDATED", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "SIGNUP_CONSENT_OUTDATED",
        message: "Consent outdated",
        fieldId: "fixture.terms",
      },
    });
    renderForm();

    await fillAccount(user);
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: EN.submit }));

    expect(
      await screen.findByText(
        "The terms changed after you opened this page. Reload the page and accept the current version.",
      ),
    ).toBeInTheDocument();
    expect(termsCheckbox()).toHaveAttribute("aria-invalid", "true");
  });

  it("shows the Polish outdated terms message in pl", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({
      data: null,
      error: {
        status: 400,
        code: "SIGNUP_CONSENT_OUTDATED",
        message: "Consent outdated",
        fieldId: "fixture.terms",
      },
    });
    renderForm(PL);

    await fillAccount(user, PL);
    await user.type(screen.getByLabelText("Firma"), "Acme");
    await user.click(termsCheckbox(PL));
    await user.click(screen.getByRole("button", { name: PL.submit }));

    expect(
      await screen.findByText(
        "Warunki zmieniły się od otwarcia tej strony. Odśwież stronę i zaakceptuj aktualną wersję.",
      ),
    ).toBeInTheDocument();
  });
});

describe("useAuthFormContext inside the sign-up form", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collected.length = 0;
  });

  it("collectSignupFields returns null while the consent is unticked and nothing is sent", async () => {
    const user = userEvent.setup();
    renderForm(EN, { withProbe: true });

    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(screen.getByRole("button", { name: "probe" }));

    await waitFor(() => expect(collected).toHaveLength(1));
    expect(collected[0]).toMatchObject({ mode: "sign-up", values: null });
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("collectSignupFields returns the field values without needing the password fields", async () => {
    const user = userEvent.setup();
    renderForm(EN, {
      withProbe: true,
      invitationId: "11111111-1111-4111-8111-111111111111",
    });

    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: "probe" }));

    await waitFor(() => expect(collected).toHaveLength(1));
    expect(collected[0]).toMatchObject({
      mode: "sign-up",
      invitationId: "11111111-1111-4111-8111-111111111111",
      values: { "fixture.company": "Acme", "fixture.terms": 2 },
    });
    expect(mockSignUp).not.toHaveBeenCalled();
  });
});

const SIZE: SignupFieldDefinition = {
  id: "fixture.size",
  kind: "select",
  label: "fixture.size-label",
  required: false,
  options: [
    { value: "s", label: "fixture.size-s" },
    { value: "m", label: "fixture.size-m" },
  ],
};

const SOURCE: SignupFieldDefinition = {
  id: "fixture.source",
  kind: "text",
  label: "fixture.source-label",
  help: "fixture.source-help",
  required: false,
};

const REGION: SignupFieldDefinition = {
  id: "fixture.region",
  kind: "text",
  label: "fixture.region-label",
  required: false,
  defaultValue: "x",
};

const UPDATES: SignupFieldDefinition = {
  id: "fixture.updates",
  kind: "checkbox",
  label: "fixture.updates-label",
  required: false,
  defaultValue: true,
};

function serverRefusal(error: Record<string, unknown>) {
  mockSignUp.mockResolvedValue({
    data: null,
    error: { status: 400, ...error },
  });
}

async function submitValidFixture(user: ReturnType<typeof userEvent.setup>) {
  await fillAccount(user);
  await user.type(screen.getByLabelText("Company"), "Acme");
  await user.click(termsCheckbox());
  await user.click(screen.getByRole("button", { name: EN.submit }));
}

describe("SignUpForm: server refusals and where they show", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collected.length = 0;
  });

  it("a SIGNUP_FIELD_INVALID naming fixture.company shows no toast and focuses the invalid company input", async () => {
    const user = userEvent.setup();
    serverRefusal({
      code: "SIGNUP_FIELD_INVALID",
      message: "Invalid sign-up field",
      fieldId: "fixture.company",
    });
    renderForm();

    await submitValidFixture(user);

    expect(await screen.findByText("Check this field")).toBeInTheDocument();
    expect(screen.getByLabelText("Company")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(screen.getByLabelText("Company")).toHaveFocus();
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("a SIGNUP_FIELD_INVALID with an empty fieldId shows the generic sign-up failure toast and marks no field", async () => {
    const user = userEvent.setup();
    serverRefusal({
      code: "SIGNUP_FIELD_INVALID",
      message: "Invalid sign-up field",
      fieldId: "",
    });
    renderForm();

    await submitValidFixture(user);

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Could not create the account",
      ),
    );
    expect(screen.queryByText("Check this field")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Company")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    expect(termsCheckbox()).toHaveAttribute("aria-invalid", "false");
  });

  it("a SIGNUP_FIELD_INVALID with an empty fieldId shows the Polish generic sign-up failure toast in pl", async () => {
    const user = userEvent.setup();
    serverRefusal({
      code: "SIGNUP_FIELD_INVALID",
      message: "Invalid sign-up field",
      fieldId: "",
    });
    renderForm(PL);

    await fillAccount(user, PL);
    await user.type(screen.getByLabelText("Firma"), "Acme");
    await user.click(termsCheckbox(PL));
    await user.click(screen.getByRole("button", { name: PL.submit }));

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith(
        "Nie udało się utworzyć konta",
      ),
    );
    expect(screen.queryByText("Sprawdź to pole")).not.toBeInTheDocument();
  });

  it("a SIGNUP_DISABLED carrying a fieldId shows the sign-up disabled toast, not an error under the field", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({
      data: null,
      error: {
        status: 403,
        code: "SIGNUP_DISABLED",
        message: "Sign-up is disabled",
        fieldId: "fixture.company",
      },
    });
    renderForm();

    await submitValidFixture(user);

    await waitFor(() =>
      expect(mockToastError).toHaveBeenCalledWith("Sign-up is disabled"),
    );
    expect(screen.queryByText("Check this field")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Company")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
  });
});

describe("SignUpForm: client validation and the sent payload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    collected.length = 0;
  });

  it("every field starts with aria-invalid false", () => {
    renderForm();

    expect(screen.getByLabelText("Company")).toHaveAttribute(
      "aria-invalid",
      "false",
    );
    expect(
      screen.getByRole("checkbox", { name: "Send me news" }),
    ).toHaveAttribute("aria-invalid", "false");
    expect(termsCheckbox()).toHaveAttribute("aria-invalid", "false");
  });

  it("an empty password and an unticked consent mark the consent invalid in the same submit", async () => {
    const user = userEvent.setup();
    renderForm();

    await user.type(screen.getByLabelText(EN.name), "Ada Lovelace");
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() =>
      expect(termsCheckbox()).toHaveAttribute("aria-invalid", "true"),
    );
    expect(screen.getByLabelText(EN.password)).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("with the newsletter unticked signupFields is exactly the company and the consent version", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: {}, error: null });
    renderForm();

    await submitValidFixture(user);

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0]?.[0]?.signupFields).toEqual({
      "fixture.company": "Acme",
      "fixture.terms": 2,
    });
  });

  it("with the newsletter ticked signupFields carries newsletter true", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: {}, error: null });
    renderForm();

    await fillAccount(user);
    await user.type(screen.getByLabelText("Company"), "Acme");
    await user.click(screen.getByRole("checkbox", { name: "Send me news" }));
    await user.click(termsCheckbox());
    await user.click(screen.getByRole("button", { name: EN.submit }));

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0]?.[0]?.signupFields).toEqual({
      "fixture.company": "Acme",
      "fixture.newsletter": true,
      "fixture.terms": 2,
    });
  });

  it("an optional text field left empty is not sent", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: {}, error: null });
    renderForm(EN, { fields: [...fixtureFields, SOURCE] });

    await submitValidFixture(user);

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0]?.[0]?.signupFields).toEqual({
      "fixture.company": "Acme",
      "fixture.terms": 2,
    });
  });

  it("a select field renders its translated options and sends the chosen value", async () => {
    const user = userEvent.setup();
    mockSignUp.mockResolvedValue({ data: {}, error: null });
    renderForm(EN, { fields: [...fixtureFields, SIZE] });

    expect(
      screen.getByRole("option", { name: "Small team" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("option", { name: "Medium team" }),
    ).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Team size"), "m");
    await submitValidFixture(user);

    await waitFor(() => expect(mockSignUp).toHaveBeenCalledTimes(1));
    expect(mockSignUp.mock.calls[0]?.[0]?.signupFields).toEqual({
      "fixture.company": "Acme",
      "fixture.terms": 2,
      "fixture.size": "m",
    });
  });

  it("renders the translated help text of a field", () => {
    renderForm(EN, { fields: [...fixtureFields, SOURCE] });

    expect(screen.getByText("Optional, helps us improve")).toBeInTheDocument();
  });

  it("a checkbox with defaultValue true renders checked and a text field with defaultValue x renders prefilled", () => {
    renderForm(EN, { fields: [...fixtureFields, REGION, UPDATES] });

    expect(
      screen.getByRole("checkbox", { name: "Product updates" }),
    ).toBeChecked();
    expect(screen.getByLabelText("Region")).toHaveValue("x");
  });
});
