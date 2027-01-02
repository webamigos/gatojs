import { NextRequest } from "next/server";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { within } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import organizationsEn from "@/features/organizations/i18n/en.json";

const { request } = vi.hoisted(() => ({ request: { cookie: "" } }));

vi.mock("next/headers", () => ({
  cookies: async () =>
    new NextRequest("http://localhost/dashboard", {
      headers: { cookie: request.cookie },
    }).cookies,
}));
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("@/shared/components/__tests__/sidebar-groups-fixture"))
      .routing,
);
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
      orgRole: "owner",
      memberRole: "owner",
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
vi.mock("@/modules.data.generated", async () => ({
  modules: (
    await import("@/shared/components/__tests__/sidebar-groups-fixture")
  ).fixtureModules,
}));
vi.mock("@/gato.config", async () => ({
  default: (
    await import("@/shared/components/__tests__/sidebar-groups-fixture")
  ).gatoConfig,
}));
vi.mock("@/server-registry.generated", () => ({ gatoConfig: {} }));
vi.mock("@/nav-icons.generated", () => ({ navIcons: {} }));

import {
  messages,
  setPath,
} from "@/shared/components/__tests__/sidebar-groups-fixture";
import AppLayout from "../layout";

async function htmlFromServer() {
  const layout = await AppLayout({
    children: <p>Page of Acme</p>,
    params: Promise.resolve({ locale: "en" }),
  });
  vi.stubGlobal("document", undefined);
  vi.stubGlobal("window", undefined);
  try {
    return renderToString(
      <TestIntlProvider
        locale="en"
        messages={{ ...messages.en, organizations: organizationsEn }}
      >
        {layout}
      </TestIntlProvider>,
    );
  } finally {
    vi.unstubAllGlobals();
  }
}

async function openPage(path: string, cookie: string) {
  setPath(path);
  request.cookie = cookie;
  const body = document.createElement("div");
  body.innerHTML = await htmlFromServer();
  const menu = within(body).getByRole("navigation");
  return {
    links: within(menu)
      .getAllByRole("link")
      .map((link) => link.textContent),
    current: within(menu)
      .queryAllByRole("link", { current: "page" })
      .map((link) => link.textContent),
    groups: within(menu)
      .getAllByRole("button")
      .map((button) => [
        button.textContent,
        button.getAttribute("aria-expanded"),
      ]),
  };
}

afterEach(() => {
  setPath("/dashboard");
  vi.unstubAllGlobals();
});

const WITHOUT_COOKIE = "NEXT_LOCALE=en";

describe("(app) layout: the groups of the menu in the HTML from the server", () => {
  it("are closed at the first visit", async () => {
    expect(await openPage("/dashboard", WITHOUT_COOKIE)).toEqual({
      links: ["Dashboard", "Reports", "Exports"],
      current: ["Dashboard"],
      groups: [
        ["Records", "false"],
        ["Settings", "false"],
      ],
    });
  });

  it("a group of the cookie is open", async () => {
    expect(
      await openPage(
        "/dashboard",
        "NEXT_LOCALE=en; sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22settings%22%5D%7D",
      ),
    ).toEqual({
      links: ["Dashboard", "Reports", "Audit log", "Users", "Exports"],
      current: ["Dashboard"],
      groups: [
        ["Records", "false"],
        ["Settings", "true"],
      ],
    });
  });

  it.each([
    ["without a cookie", WITHOUT_COOKIE],
    [
      "with a cookie that has no groups",
      "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%5D%7D",
    ],
  ])("the group of the current page is open %s", async (_name, cookie) => {
    expect(await openPage("/users", cookie)).toEqual({
      links: ["Dashboard", "Reports", "Audit log", "Users", "Exports"],
      current: ["Users"],
      groups: [
        ["Records", "false"],
        ["Settings", "true"],
      ],
    });
  });

  it("a group that the menu does not have is ignored", async () => {
    const { links } = await openPage(
      "/dashboard",
      "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22gone%22%5D%7D",
    );

    expect(links).toEqual(["Dashboard", "Reports", "Exports"]);
  });
});
