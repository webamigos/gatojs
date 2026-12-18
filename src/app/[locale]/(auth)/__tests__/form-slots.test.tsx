import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { resolveSlots } from "@/features/auth/__tests__/helpers/resolve-slots";
import {
  textContribution,
  throwingContribution,
} from "@/features/auth/__tests__/helpers/slot-contribution";

const INV_A = "11111111-1111-4111-8111-111111111111";

const { moduleSlots, installedModules, mockEnv, mockRedirect, formProps } =
  vi.hoisted(() => ({
    moduleSlots: [] as Record<string, unknown>[],
    installedModules: [] as ModuleDef[],
    mockEnv: { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: true },
    mockRedirect: vi.fn(),
    formProps: [] as Record<string, unknown>[],
  }));

vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModules: installedModules,
}));
vi.mock("@/modules.data.generated", () => ({ modules: installedModules }));
vi.mock("@/modules.generated", () => ({ moduleSlots }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));

function stubForm(name: string) {
  return function StubForm(props: {
    slots?: { header?: ReactNode; footer?: ReactNode; methods?: ReactNode };
  }) {
    formProps.push(props as Record<string, unknown>);
    return (
      <section aria-label={name}>
        <div data-testid="header">{props.slots?.header}</div>
        <div data-testid="footer">{props.slots?.footer}</div>
        <div data-testid="methods">{props.slots?.methods}</div>
      </section>
    );
  };
}

vi.mock("@/features/auth/components/sign-in-form", () => ({
  SignInForm: stubForm("sign-in"),
}));
vi.mock("@/features/auth/components/sign-up-form", () => ({
  SignUpForm: stubForm("sign-up"),
}));
vi.mock("@/features/auth/components/forgot-password-form", () => ({
  ForgotPasswordForm: stubForm("forgot-password"),
}));
vi.mock("@/features/auth/components/reset-password-form", () => ({
  ResetPasswordForm: stubForm("reset-password"),
}));

import SignInPage from "../sign-in/page";
import SignUpPage from "../sign-up/page";
import ForgotPasswordPage from "../forgot-password/page";
import ResetPasswordPage from "../reset-password/page";

type Search = Record<string, string | string[]>;

interface PageUnderTest {
  name: string;
  render: (locale: string, search?: Search) => Promise<unknown>;
}

const pages: PageUnderTest[] = [
  {
    name: "sign-in",
    render: (locale, search = {}) =>
      SignInPage({
        params: Promise.resolve({ locale }),
        searchParams: Promise.resolve(search),
      }),
  },
  {
    name: "sign-up",
    render: (locale, search = {}) =>
      SignUpPage({
        params: Promise.resolve({ locale }),
        searchParams: Promise.resolve(search),
      }),
  },
  {
    name: "forgot-password",
    render: (locale, search = {}) =>
      (ForgotPasswordPage as unknown as (props: unknown) => Promise<unknown>)({
        params: Promise.resolve({ locale }),
        searchParams: Promise.resolve(search),
      }),
  },
  {
    name: "reset-password",
    render: (locale, search = {}) =>
      (ResetPasswordPage as unknown as (props: unknown) => Promise<unknown>)({
        params: Promise.resolve({ locale }),
        searchParams: Promise.resolve(search),
      }),
  },
];

async function renderPage(
  page: PageUnderTest,
  locale = "pl",
  search: Search = {},
) {
  const tree = await resolveSlots(
    (await page.render(locale, search)) as ReactNode,
  );
  return render(<>{tree}</>);
}

function setContributions(items: Record<string, unknown>[]) {
  moduleSlots.splice(0, moduleSlots.length, ...items);
}

function lastSlotsProp(): Record<string, unknown> {
  const props = formProps[formProps.length - 1];
  return (props?.slots ?? {}) as Record<string, unknown>;
}

beforeEach(() => {
  setContributions([]);
  formProps.splice(0, formProps.length);
  mockEnv.MULTI_ORG = false;
  mockEnv.AUTH_PUBLIC_SIGNUP = true;
  mockRedirect.mockReset();
  mockRedirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
  installedModules.splice(
    0,
    installedModules.length,
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    { key: "pages", nav: [], routePrefixes: ["/pages"], public: true },
  );
});

describe.each(pages)("$name page form slots", (page) => {
  const header = `auth.${page.name}.header`;
  const footer = `auth.${page.name}.footer`;

  it("passes no slot content when nothing contributes", async () => {
    await renderPage(page);

    const slots = lastSlotsProp();
    expect(slots.header).toBeUndefined();
    expect(slots.footer).toBeUndefined();
    expect(slots.methods).toBeUndefined();
  });

  it("renders a header contribution in the header area only", async () => {
    setContributions([
      textContribution({
        slot: header,
        module: "pages",
        id: "pages.banner",
        text: "Maintenance on Friday",
      }),
    ]);
    await renderPage(page);

    expect(
      within(screen.getByTestId("header")).getByText("Maintenance on Friday"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("footer")).queryByText("Maintenance on Friday"),
    ).toBeNull();
  });

  it("renders a footer contribution in the footer area only", async () => {
    setContributions([
      textContribution({
        slot: footer,
        module: "pages",
        id: "pages.terms",
        text: "By continuing you accept the terms",
      }),
    ]);
    await renderPage(page);

    expect(
      within(screen.getByTestId("footer")).getByText(
        "By continuing you accept the terms",
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("header")).queryByText(
        "By continuing you accept the terms",
      ),
    ).toBeNull();
  });

  it("gives header and footer contributions the locale", async () => {
    const received: Record<string, unknown>[] = [];
    setContributions([
      textContribution({
        slot: header,
        module: "pages",
        id: "pages.banner",
        text: "H",
        received,
      }),
      textContribution({
        slot: footer,
        module: "pages",
        id: "pages.terms",
        text: "F",
        received,
      }),
    ]);
    await renderPage(page, "en");

    expect(received).toHaveLength(2);
    expect(received[0]).toEqual({ locale: "en" });
    expect(received[1]).toEqual({ locale: "en" });
  });

  it("ignores contributions to the slots of other forms", async () => {
    const otherName = page.name === "sign-in" ? "sign-up" : "sign-in";
    setContributions([
      textContribution({
        slot: `auth.${otherName}.header`,
        module: "pages",
        id: "pages.other",
        text: "Other form banner",
      }),
    ]);
    await renderPage(page);

    expect(screen.queryByText("Other form banner")).toBeNull();
    expect(lastSlotsProp().header).toBeUndefined();
  });

  it("hides a contribution of a module that is not public", async () => {
    setContributions([
      textContribution({
        slot: header,
        module: "dashboard",
        id: "dashboard.banner",
        text: "Internal banner",
      }),
    ]);
    await renderPage(page);

    expect(screen.queryByText("Internal banner")).toBeNull();
    expect(lastSlotsProp().header).toBeUndefined();
  });

  it("hides a contribution limited to owners from the anonymous visitor", async () => {
    setContributions([
      textContribution({
        slot: footer,
        module: "pages",
        id: "pages.owners",
        text: "Owners only",
        roles: ["owner"],
      }),
    ]);
    await renderPage(page);

    expect(screen.queryByText("Owners only")).toBeNull();
    expect(lastSlotsProp().footer).toBeUndefined();
  });

  it("keeps the form and the other contributions when one contribution throws", async () => {
    setContributions([
      throwingContribution({
        slot: header,
        module: "pages",
        id: "pages.broken",
      }),
      textContribution({
        slot: header,
        module: "pages",
        id: "pages.fine",
        text: "Still here",
      }),
    ]);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await renderPage(page);

    expect(screen.getByRole("region", { name: page.name })).toBeInTheDocument();
    expect(screen.getByText("Still here")).toBeInTheDocument();
    expect(screen.queryByText("contribution exploded")).toBeNull();
  });
});

describe.each(
  pages.filter(({ name }) => name === "sign-in" || name === "sign-up"),
)("$name page methods slot", (page) => {
  it("renders an auth.methods contribution in the methods area", async () => {
    setContributions([
      textContribution({
        slot: "auth.methods",
        module: "pages",
        id: "pages.sso",
        text: "Corporate SSO",
      }),
    ]);
    await renderPage(page);

    expect(
      within(screen.getByTestId("methods")).getByText("Corporate SSO"),
    ).toBeInTheDocument();
  });

  it("passes no methods content when nothing contributes to auth.methods", async () => {
    setContributions([
      textContribution({
        slot: `auth.${page.name}.header`,
        module: "pages",
        id: "pages.banner",
        text: "Banner",
      }),
    ]);
    await renderPage(page);

    expect(lastSlotsProp().methods).toBeUndefined();
  });

  it("hides an auth.methods contribution of a module that is not public", async () => {
    setContributions([
      textContribution({
        slot: "auth.methods",
        module: "dashboard",
        id: "dashboard.sso",
        text: "Hidden SSO",
      }),
    ]);
    await renderPage(page);

    expect(screen.queryByText("Hidden SSO")).toBeNull();
    expect(lastSlotsProp().methods).toBeUndefined();
  });
});

describe("sign-in page methods context", () => {
  const signIn = pages[0];

  it("gives the locale, the sign-in mode and the next path", async () => {
    const received: Record<string, unknown>[] = [];
    setContributions([
      textContribution({
        slot: "auth.methods",
        module: "pages",
        id: "pages.sso",
        text: "SSO",
        received,
      }),
    ]);
    await renderPage(signIn, "en", { next: "/users" });

    expect(received).toEqual([
      {
        locale: "en",
        mode: "sign-in",
        invitationId: undefined,
        next: "/users",
      },
    ]);
  });

  it("uses the first next when it is repeated", async () => {
    const received: Record<string, unknown>[] = [];
    setContributions([
      textContribution({
        slot: "auth.methods",
        module: "pages",
        id: "pages.sso",
        text: "SSO",
        received,
      }),
    ]);
    await renderPage(signIn, "pl", { next: ["/a", "/b"] });

    expect(received).toEqual([
      { locale: "pl", mode: "sign-in", invitationId: undefined, next: "/a" },
    ]);
  });

  it("gives no next without a query", async () => {
    const received: Record<string, unknown>[] = [];
    setContributions([
      textContribution({
        slot: "auth.methods",
        module: "pages",
        id: "pages.sso",
        text: "SSO",
        received,
      }),
    ]);
    await renderPage(signIn, "pl");

    expect(received).toEqual([
      {
        locale: "pl",
        mode: "sign-in",
        invitationId: undefined,
        next: undefined,
      },
    ]);
  });
});

describe("sign-in page sign-up link", () => {
  const signIn = pages[0];

  it("tells the form that sign-up is open when public sign-up is on", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = true;
    await renderPage(signIn);

    expect(formProps[0].signUpOpen).toBe(true);
  });

  it("tells the form that sign-up is closed when public sign-up is off", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    await renderPage(signIn);

    expect(formProps[0].signUpOpen).toBe(false);
  });
});

describe("sign-up page", () => {
  const signUp = pages[1];

  it("gives the header the locale and the invitation", async () => {
    const received: Record<string, unknown>[] = [];
    setContributions([
      textContribution({
        slot: "auth.sign-up.header",
        module: "pages",
        id: "pages.banner",
        text: "Invited",
        received,
      }),
    ]);
    await renderPage(signUp, "pl", { invitationId: INV_A });

    expect(received).toEqual([{ locale: "pl", invitationId: INV_A }]);
  });

  it("gives the methods contribution the sign-up mode and the invitation", async () => {
    const received: Record<string, unknown>[] = [];
    setContributions([
      textContribution({
        slot: "auth.methods",
        module: "pages",
        id: "pages.sso",
        text: "SSO",
        received,
      }),
    ]);
    await renderPage(signUp, "en", { invitationId: INV_A });

    expect(received).toEqual([
      { locale: "en", mode: "sign-up", invitationId: INV_A, next: undefined },
    ]);
  });

  it("uses the first invitation when invitationId is repeated", async () => {
    const received: Record<string, unknown>[] = [];
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    setContributions([
      textContribution({
        slot: "auth.sign-up.footer",
        module: "pages",
        id: "pages.terms",
        text: "Terms",
        received,
      }),
    ]);
    await renderPage(signUp, "pl", {
      invitationId: [INV_A, "33333333-3333-4333-8333-333333333333"],
    });

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(received).toEqual([{ locale: "pl", invitationId: INV_A }]);
  });

  it("gives no invitation when public sign-up is on and none is in the query", async () => {
    const received: Record<string, unknown>[] = [];
    setContributions([
      textContribution({
        slot: "auth.sign-up.header",
        module: "pages",
        id: "pages.banner",
        text: "Open",
        received,
      }),
    ]);
    await renderPage(signUp, "pl");

    expect(received).toEqual([{ locale: "pl", invitationId: undefined }]);
  });

  it("redirects to sign-in without public sign-up and without an invitation", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;

    await expect(renderPage(signUp, "en")).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "en",
    });
    expect(formProps).toHaveLength(0);
  });

  it("does not redirect without public sign-up when an invitation is given", async () => {
    mockEnv.AUTH_PUBLIC_SIGNUP = false;
    await renderPage(signUp, "pl", { invitationId: INV_A });

    expect(mockRedirect).not.toHaveBeenCalled();
    expect(formProps).toHaveLength(1);
  });
});
