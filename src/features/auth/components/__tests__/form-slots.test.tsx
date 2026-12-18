import type { ReactElement } from "react";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TestIntlProvider } from "@/test/intl";
import authEn from "../../i18n/en.json";
import { renderAuthForm } from "./helpers/render";

vi.mock("@/shared/lib/auth/client", () => ({
  authClient: {
    signIn: { email: vi.fn() },
    signUp: { email: vi.fn() },
    requestPasswordReset: vi.fn(),
    resetPassword: vi.fn(),
  },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams("token=valid-token-123"),
}));
vi.mock("@/i18n/routing", () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

import { SignInForm } from "../sign-in-form";
import { SignUpForm } from "../sign-up-form";
import { ForgotPasswordForm } from "../forgot-password-form";
import { ResetPasswordForm } from "../reset-password-form";

interface Slots {
  header?: ReactElement;
  footer?: ReactElement;
  methods?: ReactElement;
}

interface FormUnderTest {
  name: string;
  submit: string;
  hasMethods: boolean;
  build: (slots?: Slots) => ReactElement;
}

const forms: FormUnderTest[] = [
  {
    name: "sign-in",
    submit: "Zaloguj się",
    hasMethods: true,
    build: (slots) => <SignInForm slots={slots} />,
  },
  {
    name: "sign-up",
    submit: "Zarejestruj się",
    hasMethods: true,
    build: (slots) => <SignUpForm slots={slots} />,
  },
  {
    name: "forgot-password",
    submit: "Wyślij link",
    hasMethods: false,
    build: (slots) => <ForgotPasswordForm slots={slots} />,
  },
  {
    name: "reset-password",
    submit: "Zapisz nowe hasło",
    hasMethods: false,
    build: (slots) => <ResetPasswordForm slots={slots} />,
  },
];

const HEADER = <p>Maintenance on Friday</p>;
const FOOTER = <p>Terms apply</p>;
const METHODS = <p>Corporate SSO</p>;

function card(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[data-slot="card"]');
  if (element === null) {
    throw new Error("no card rendered");
  }
  return element;
}

function follows(first: Node, second: Node): boolean {
  return Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );
}

describe.each(forms)("$name form slots", (form) => {
  it("without slots renders the card as before: header and content only", () => {
    renderAuthForm(form.build());

    const element = card();
    expect(element.children).toHaveLength(2);
    const content = element.querySelector('[data-slot="card-content"]');
    expect(content?.children).toHaveLength(1);
    expect(content?.firstElementChild?.tagName).toBe("FORM");
    expect(screen.queryByText("lub kontynuuj przez")).toBeNull();
  });

  it("with an empty slots object renders the card as before", () => {
    renderAuthForm(form.build({}));

    const content = card().querySelector('[data-slot="card-content"]');
    expect(card().children).toHaveLength(2);
    expect(content?.children).toHaveLength(1);
    expect(screen.queryByText("lub kontynuuj przez")).toBeNull();
  });

  it("renders the header inside the card, before the first field", () => {
    renderAuthForm(form.build({ header: HEADER }));

    const header = screen.getByText("Maintenance on Friday");
    expect(card().contains(header)).toBe(true);
    const firstField = card().querySelector("input");
    expect(firstField).not.toBeNull();
    expect(follows(header, firstField as Node)).toBe(true);
  });

  it("renders the footer inside the card, after the submit button", () => {
    renderAuthForm(form.build({ footer: FOOTER }));

    const footer = screen.getByText("Terms apply");
    const submit = screen.getByRole("button", { name: form.submit });
    expect(card().contains(footer)).toBe(true);
    expect(follows(submit, footer)).toBe(true);
  });

  it("renders the header before the footer", () => {
    renderAuthForm(form.build({ header: HEADER, footer: FOOTER }));

    expect(
      follows(
        screen.getByText("Maintenance on Friday"),
        screen.getByText("Terms apply"),
      ),
    ).toBe(true);
  });

  it("does not show the methods divider when only header and footer are given", () => {
    renderAuthForm(form.build({ header: HEADER, footer: FOOTER }));

    expect(screen.queryByText("lub kontynuuj przez")).toBeNull();
  });
});

describe.each(forms.filter(({ hasMethods }) => hasMethods))(
  "$name form methods slot",
  (form) => {
    it("renders the divider and then the methods after the form", () => {
      renderAuthForm(form.build({ methods: METHODS }));

      const divider = screen.getByText("lub kontynuuj przez");
      const methods = screen.getByText("Corporate SSO");
      const formElement = card().querySelector("form") as HTMLElement;
      expect(card().contains(methods)).toBe(true);
      expect(formElement.contains(methods)).toBe(false);
      expect(formElement.contains(divider)).toBe(false);
      expect(follows(formElement, divider)).toBe(true);
      expect(follows(divider, methods)).toBe(true);
    });

    it("shows the divider text in English", () => {
      render(
        <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
          {form.build({ methods: METHODS })}
        </TestIntlProvider>,
      );

      expect(screen.getByText("or continue with")).toBeInTheDocument();
      expect(screen.queryByText("lub kontynuuj przez")).toBeNull();
    });

    it("keeps the header above the form and the footer under the submit button with methods present", () => {
      renderAuthForm(
        form.build({ header: HEADER, footer: FOOTER, methods: METHODS }),
      );

      const submit = screen.getByRole("button", { name: form.submit });
      expect(follows(screen.getByText("Maintenance on Friday"), submit)).toBe(
        true,
      );
      expect(follows(submit, screen.getByText("Terms apply"))).toBe(true);
      expect(follows(submit, screen.getByText("Corporate SSO"))).toBe(true);
    });
  },
);

describe("sign-in form sign-up link", () => {
  function renderIn(locale: "pl" | "en", ui: ReactElement) {
    if (locale === "pl") {
      return renderAuthForm(ui);
    }
    return render(
      <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
        {ui}
      </TestIntlProvider>,
    );
  }

  it("shows the prompt and a link to /sign-up in Polish when sign-up is open", () => {
    renderIn("pl", <SignInForm signUpOpen />);

    expect(screen.getByText("Nie masz jeszcze konta?")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Zarejestruj się" });
    expect(link).toHaveAttribute("href", "/sign-up");
  });

  it("shows the prompt and a link to /sign-up in English when sign-up is open", () => {
    renderIn("en", <SignInForm signUpOpen />);

    expect(screen.getByText("No account yet?")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Sign up" });
    expect(link).toHaveAttribute("href", "/sign-up");
  });

  it("separates the prompt from the link with one space in English", () => {
    renderIn("en", <SignInForm signUpOpen />);

    const paragraph = screen.getByText("No account yet?");
    expect(paragraph.textContent).toBe("No account yet? Sign up");
  });

  it("separates the prompt from the link with one space in Polish", () => {
    renderIn("pl", <SignInForm signUpOpen />);

    const paragraph = screen.getByText("Nie masz jeszcze konta?");
    expect(paragraph.textContent).toBe(
      "Nie masz jeszcze konta? Zarejestruj się",
    );
  });

  it("puts the link inside the card", () => {
    renderIn("pl", <SignInForm signUpOpen />);

    expect(
      within(card()).getByRole("link", { name: "Zarejestruj się" }),
    ).toBeInTheDocument();
  });

  it("shows neither prompt nor link when sign-up is closed", () => {
    renderIn("pl", <SignInForm signUpOpen={false} />);

    expect(screen.queryByText("Nie masz jeszcze konta?")).toBeNull();
    expect(screen.queryByRole("link", { name: "Zarejestruj się" })).toBeNull();
  });

  it("shows neither prompt nor link when signUpOpen is not given", () => {
    renderIn("en", <SignInForm />);

    expect(screen.queryByText("No account yet?")).toBeNull();
    expect(screen.queryByRole("link", { name: "Sign up" })).toBeNull();
  });
});
