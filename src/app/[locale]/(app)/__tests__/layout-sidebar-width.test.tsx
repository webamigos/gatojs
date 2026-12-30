import { NextRequest } from "next/server";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { within } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import accountEn from "@/features/account/i18n/en.json";
import dashboardEn from "@/features/dashboard/i18n/en.json";
import organizationsEn from "@/features/organizations/i18n/en.json";

const { request } = vi.hoisted(() => ({ request: { cookie: "" } }));

vi.mock("next/headers", () => ({
  cookies: async () =>
    new NextRequest("http://localhost/dashboard", {
      headers: { cookie: request.cookie },
    }).cookies,
}));
vi.mock("@/i18n/routing", () => ({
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
  redirect: vi.fn(),
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("@/shared/lib/auth/client", () => ({ authClient: {} }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getCurrentUserWithImpersonation: async () => ({
    user: { id: "u-ann", name: "Ann", email: "ann@acme.example" },
    impersonatedBy: null,
    expiresAt: null,
    impersonationReason: null,
  }),
}));
vi.mock("@/shared/lib/auth/org-context", () => {
  class NoOrganizationError extends Error {
    name = "NoOrganizationError";
  }
  return {
    NoOrganizationError,
    getOrgContext: async () => ({
      userId: "u-ann",
      organizationId: "org-acme",
      orgRole: "member",
      memberRole: "member",
      userRole: "user",
      serviceMode: false,
      timezone: "Europe/Warsaw",
    }),
  };
});
vi.mock(
  "@/features/organizations/services/queries/switchable-organizations-query",
  () => ({ getSwitchableOrganizationsQuery: async () => [] }),
);
vi.mock("@/features/users/components/impersonation-banner", () => ({
  ImpersonationBanner: () => null,
}));
vi.mock("@/shared/components/slot", () => ({ Slot: () => null }));
vi.mock("@/modules.client.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.client.generated")>();
  return {
    ...original,
    clientModules: original.clientModules.filter((moduleDef) =>
      ["account", "dashboard"].includes(moduleDef.key),
    ),
    gatoBranding: {},
  };
});
vi.mock("@/nav-icons.generated", () => ({ navIcons: {} }));

import AppLayout from "../layout";

const messages = {
  ...coreEn,
  account: accountEn,
  dashboard: dashboardEn,
  organizations: organizationsEn,
};

async function htmlFromServer() {
  const layout = await AppLayout({
    children: <p>Page of Acme</p>,
    params: Promise.resolve({ locale: "en" }),
  });
  vi.stubGlobal("document", undefined);
  vi.stubGlobal("window", undefined);
  try {
    return renderToString(
      <TestIntlProvider locale="en" messages={messages}>
        {layout}
      </TestIntlProvider>,
    );
  } finally {
    vi.unstubAllGlobals();
  }
}

async function openPage() {
  const html = await htmlFromServer();
  const body = document.createElement("div");
  body.innerHTML = html;
  const sidebar = within(within(body).getByRole("complementary"));
  return {
    page: body.textContent,
    links: sidebar.getAllByRole("link").map((link) => link.textContent),
    toggle: sidebar
      .getByRole("button", { name: /menu$/ })
      .getAttribute("aria-label"),
  };
}

beforeEach(() => {
  request.cookie = "";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("(app) layout: the width of the sidebar in the HTML from the server", () => {
  it("without a cookie has the labels", async () => {
    request.cookie = "NEXT_LOCALE=en";

    const { links, toggle } = await openPage();

    expect(links).toEqual(["Dashboard", "Account"]);
    expect(toggle).toBe("Collapse menu");
  });

  it("with the cookie of a narrow sidebar has only icons", async () => {
    request.cookie =
      "NEXT_LOCALE=en; sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D; other=1";

    const { links, toggle } = await openPage();

    expect(links).toEqual(["", ""]);
    expect(toggle).toBe("Expand menu");
  });

  it("with the cookie of a wide sidebar has the labels", async () => {
    request.cookie =
      "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22settings%22%5D%7D";

    const { links, toggle } = await openPage();

    expect(links).toEqual(["Dashboard", "Account"]);
    expect(toggle).toBe("Collapse menu");
  });

  it("does not take the state from a cookie with a similar name", async () => {
    request.cookie =
      "sidebar-other=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D; my-sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D";

    const { links, toggle } = await openPage();

    expect(links).toEqual(["Dashboard", "Account"]);
    expect(toggle).toBe("Collapse menu");
  });

  it.each([
    ["{", "sidebar=%7B"],
    ["[]", "sidebar=%5B%5D"],
    ['{"collapsed":"yes"}', "sidebar=%7B%22collapsed%22%3A%22yes%22%7D"],
    ["an empty text", "sidebar="],
    ["a broken encoding", "sidebar=%E0%A4%A"],
    [
      "a number among the groups",
      "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B1%5D%7D",
    ],
  ])(
    "renders the page with the labels when the cookie is %s",
    async (_label, cookie) => {
      request.cookie = cookie;

      const { page, links, toggle } = await openPage();

      expect(page).toContain("Page of Acme");
      expect(links).toEqual(["Dashboard", "Account"]);
      expect(toggle).toBe("Collapse menu");
    },
  );
});
