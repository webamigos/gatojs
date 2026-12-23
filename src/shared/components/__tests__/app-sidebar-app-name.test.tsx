import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/pl.json";
import accountPl from "@/features/account/i18n/pl.json";
import dashboardPl from "@/features/dashboard/i18n/pl.json";
import organizationsPl from "@/features/organizations/i18n/pl.json";
import usersPl from "@/features/users/i18n/pl.json";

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
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signOut: vi.fn() },
}));
vi.mock("@/modules.client.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.client.generated")>();
  const coreKeys = ["account", "auth", "dashboard", "organizations", "users"];
  return {
    ...original,
    clientModules: original.clientModules.filter((moduleDef) =>
      coreKeys.includes(moduleDef.key),
    ),
    gatoBranding: {},
  };
});
vi.mock("@/nav-icons.generated", () => ({ navIcons: {} }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/gato.config", () => ({ default: { app: { name: "Acme" } } }));

import { AppSidebar, MobileHeader, SidebarProvider } from "../app-sidebar";

const messages = {
  ...coreMessages,
  dashboard: dashboardPl,
  account: accountPl,
  organizations: organizationsPl,
  users: usersPl,
};

describe("sidebar heading with app.name in gato.config.ts", () => {
  it("the expanded sidebar heading shows app.name instead of the creation-time name", () => {
    render(
      <TestIntlProvider locale="pl" messages={messages}>
        <SidebarProvider>
          <AppSidebar
            accessContext={{
              userRole: "user",
              orgRole: "member",
              multiOrg: false,
            }}
            userName="Jan Kowalski"
            userEmail="jan@firma.pl"
          />
        </SidebarProvider>
      </TestIntlProvider>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Acme" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Gato Project")).toBeNull();
  });

  it("the mobile header heading shows app.name instead of the creation-time name", () => {
    render(
      <TestIntlProvider locale="pl" messages={messages}>
        <SidebarProvider>
          <MobileHeader />
        </SidebarProvider>
      </TestIntlProvider>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Acme" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Gato Project")).toBeNull();
  });
});
