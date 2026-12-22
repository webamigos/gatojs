import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { resolveSlots } from "@/features/auth/__tests__/helpers/resolve-slots";
import { textContribution } from "@/features/auth/__tests__/helpers/slot-contribution";
import authEn from "@/features/auth/i18n/en.json";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { TestIntlProvider } from "@/test/intl";

const { moduleSlots, installedModules, mockEnv, authConfig } = vi.hoisted(
  () => ({
    moduleSlots: [] as Record<string, unknown>[],
    installedModules: [] as ModuleDef[],
    mockEnv: {} as Record<string, unknown>,
    authConfig: { socialProviders: [] as { id: string }[] },
  }),
);

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/gato.config", () => ({ default: { auth: authConfig } }));
vi.mock("@/modules.generated", () => ({ moduleSlots }));
vi.mock("@/modules.data.generated", () => ({ modules: installedModules }));
vi.mock("@/shared/lib/auth/client", () => ({ authClient: {} }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

import SocialProvidersContribution from "@/features/auth/components/social-providers-contribution";
import authModule from "@/features/auth/module";
import { slots as authSlots } from "@/features/auth/slots";
import SignInPage from "../sign-in/page";
import SignUpPage from "../sign-up/page";

const DIVIDER = "or continue with";

const GOOGLE_ID = { AUTH_GOOGLE_CLIENT_ID: "google-id" };
const GOOGLE_SECRET = { AUTH_GOOGLE_CLIENT_SECRET: "google-secret" };
const GITHUB_KEYS = {
  AUTH_GITHUB_CLIENT_ID: "github-id",
  AUTH_GITHUB_CLIENT_SECRET: "github-secret",
};

const pages = [
  {
    name: "sign-in",
    submit: "Sign in",
    header: "auth.sign-in.header",
    Page: SignInPage,
  },
  {
    name: "sign-up",
    submit: "Sign up",
    header: "auth.sign-up.header",
    Page: SignUpPage,
  },
];

function setProviders(...ids: string[]) {
  authConfig.socialProviders = ids.map((id) => ({ id }));
}

function contribute(options: { slot: string; module: string; text: string }) {
  moduleSlots.push(
    textContribution({ ...options, id: `${options.module}.extra` }),
  );
}

beforeEach(() => {
  for (const name of [
    "AUTH_GOOGLE_CLIENT_ID",
    "AUTH_GOOGLE_CLIENT_SECRET",
    "AUTH_GITHUB_CLIENT_ID",
    "AUTH_GITHUB_CLIENT_SECRET",
  ]) {
    vi.stubEnv(name, undefined);
    delete mockEnv[name];
  }
  Object.assign(mockEnv, { MULTI_ORG: false, AUTH_PUBLIC_SIGNUP: true });
  setProviders();
  installedModules.splice(
    0,
    installedModules.length,
    authModule,
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    { key: "pages", nav: [], routePrefixes: ["/pages"], public: true },
  );
  moduleSlots.splice(
    0,
    moduleSlots.length,
    ...authSlots.map((contribution) => ({
      ...contribution,
      module: "auth",
      kind: "server",
    })),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(pages)(
  "$name page methods divider",
  ({ submit, header, Page }) => {
    async function renderPage() {
      const page = await Page({
        params: Promise.resolve({ locale: "en" }),
        searchParams: Promise.resolve({}),
      });
      const tree = await resolveSlots(page, [SocialProvidersContribution]);
      render(
        <TestIntlProvider locale="en" messages={{ ...coreEn, auth: authEn }}>
          {tree}
        </TestIntlProvider>,
      );
      expect(screen.getByRole("button", { name: submit })).toBeInTheDocument();
    }

    function expectNoMethods() {
      expect(screen.queryByText(DIVIDER)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /^Continue with/ }),
      ).not.toBeInTheDocument();
    }

    it("has no divider when no provider is in the config", async () => {
      await renderPage();

      expectNoMethods();
    });

    it.each([
      { credentials: "no credentials", keys: {} },
      { credentials: "only a client id", keys: GOOGLE_ID },
      { credentials: "only a client secret", keys: GOOGLE_SECRET },
      {
        credentials: "a blank client secret",
        keys: { ...GOOGLE_ID, AUTH_GOOGLE_CLIENT_SECRET: "  " },
      },
    ])(
      "has no divider when the listed provider has $credentials",
      async ({ keys }) => {
        setProviders("google");
        Object.assign(mockEnv, keys);

        await renderPage();

        expectNoMethods();
      },
    );

    it("has no divider when credentials are set for a provider missing from the config", async () => {
      Object.assign(mockEnv, GOOGLE_ID, GOOGLE_SECRET);

      await renderPage();

      expectNoMethods();
    });

    it("shows the divider and the button of a provider with both credentials", async () => {
      setProviders("google");
      Object.assign(mockEnv, GOOGLE_ID, GOOGLE_SECRET);

      await renderPage();

      expect(screen.getByText(DIVIDER)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Continue with Google" }),
      ).toBeInTheDocument();
    });

    it("shows the divider when the credentials are only in the process environment", async () => {
      setProviders("google");
      vi.stubEnv("AUTH_GOOGLE_CLIENT_ID", "google-id");
      vi.stubEnv("AUTH_GOOGLE_CLIENT_SECRET", "google-secret");

      await renderPage();

      expect(screen.getByText(DIVIDER)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Continue with Google" }),
      ).toBeInTheDocument();
    });

    it("shows the divider and only the configured one of two listed providers", async () => {
      setProviders("google", "github");
      Object.assign(mockEnv, GITHUB_KEYS);

      await renderPage();

      expect(screen.getByText(DIVIDER)).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Continue with GitHub" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Continue with Google" }),
      ).not.toBeInTheDocument();
    });

    it.each([
      { providers: "no provider in the config", ids: [] },
      { providers: "a listed provider without credentials", ids: ["google"] },
    ])(
      "shows the divider and the method of another public module with $providers",
      async ({ ids }) => {
        setProviders(...ids);
        contribute({
          slot: "auth.methods",
          module: "pages",
          text: "Corporate SSO",
        });

        await renderPage();

        expect(screen.getByText(DIVIDER)).toBeInTheDocument();
        expect(screen.getByText("Corporate SSO")).toBeInTheDocument();
      },
    );

    it("has no divider when the only other method belongs to a module that is not public", async () => {
      contribute({
        slot: "auth.methods",
        module: "dashboard",
        text: "Internal SSO",
      });

      await renderPage();

      expectNoMethods();
      expect(screen.queryByText("Internal SSO")).not.toBeInTheDocument();
    });

    it("shows a header contribution without any provider and adds no divider for it", async () => {
      contribute({
        slot: header,
        module: "pages",
        text: "Maintenance on Friday",
      });

      await renderPage();

      expect(screen.getByText("Maintenance on Friday")).toBeInTheDocument();
      expectNoMethods();
    });
  },
);
