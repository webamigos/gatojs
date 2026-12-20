import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/en.json";
import type { AccessContext } from "@/shared/lib/auth/permissions";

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
  usePathname: () => "/files",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signOut: vi.fn() },
}));
vi.mock("lucide-react/dynamic", () => ({
  DynamicIcon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Sidebar Test Project", slug: "sidebar-test-project" },
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("@/shared/lib/auth/__tests__/member-role-fixture")).F,
}));
vi.mock("@/server-registry.generated", async () => ({
  gatoConfig: (await import("@/shared/lib/auth/__tests__/member-role-fixture"))
    .F,
}));
vi.mock("@/modules.data.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { F, fixtureModules } =
    await import("@/shared/lib/auth/__tests__/member-role-fixture");
  return {
    modules: applyGatoConfig(
      fixtureModules.map((moduleDef) =>
        moduleDef.key === "uploads"
          ? {
              ...moduleDef,
              nav: [
                {
                  id: "uploads.list",
                  href: "/files",
                  labelKey: "nav",
                  icon: "folder",
                  order: 20,
                },
                {
                  id: "uploads.all",
                  href: "/files/all",
                  labelKey: "nav-all",
                  icon: "files",
                  order: 21,
                  permission: "uploads.delete-others",
                },
              ],
            }
          : moduleDef,
      ),
      F,
    ),
  };
});
vi.mock("@/modules.client.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.client.generated")>();
  return {
    ...original,
    clientModules: (await import("@/modules.data.generated")).modules,
    gatoBranding: {},
  };
});

import { AppSidebar, SidebarProvider } from "../app-sidebar";

const messages = {
  ...coreMessages,
  uploads: { nav: "Files", "nav-all": "All files" },
};

function sidebar(accessContext: AccessContext) {
  return (
    <TestIntlProvider locale="en" messages={messages}>
      <SidebarProvider>
        <AppSidebar
          accessContext={accessContext}
          userName="Ann Smith"
          userEmail="ann@example.com"
        />
      </SidebarProvider>
    </TestIntlProvider>
  );
}

function renderSidebar(accessContext: AccessContext) {
  return render(sidebar(accessContext));
}

function navHrefs(): string[] {
  return Array.from(screen.getByRole("navigation").querySelectorAll("a")).map(
    (link) => link.getAttribute("href") ?? "",
  );
}

describe("AppSidebar with the member role", () => {
  it("shows the item guarded by uploads.delete-others to an accountant", () => {
    renderSidebar({
      userRole: "user",
      orgRole: "member",
      memberRole: "accountant",
      multiOrg: false,
    });

    expect(navHrefs()).toEqual(["/files", "/files/all"]);
    expect(screen.getByRole("link", { name: /All files/ })).toHaveAttribute(
      "href",
      "/files/all",
    );
  });

  it("hides the item guarded by uploads.delete-others from a plain member", () => {
    renderSidebar({
      userRole: "user",
      orgRole: "member",
      memberRole: "member",
      multiOrg: false,
    });

    expect(navHrefs()).toEqual(["/files"]);
    expect(screen.queryByRole("link", { name: /All files/ })).toBeNull();
  });

  it("hides the item from a member context without a member role", () => {
    renderSidebar({ userRole: "user", orgRole: "member", multiOrg: false });

    expect(navHrefs()).toEqual(["/files"]);
  });

  it("shows the guarded item after a re-render turns a plain member into an accountant", () => {
    const { rerender } = renderSidebar({
      userRole: "user",
      orgRole: "member",
      memberRole: "member",
      multiOrg: false,
    });
    expect(navHrefs()).toEqual(["/files"]);

    rerender(
      sidebar({
        userRole: "user",
        orgRole: "member",
        memberRole: "accountant",
        multiOrg: false,
      }),
    );

    expect(navHrefs()).toEqual(["/files", "/files/all"]);
  });

  it("hides the guarded item after a re-render turns an accountant into a plain member", () => {
    const { rerender } = renderSidebar({
      userRole: "user",
      orgRole: "member",
      memberRole: "accountant",
      multiOrg: false,
    });
    expect(navHrefs()).toEqual(["/files", "/files/all"]);

    rerender(
      sidebar({
        userRole: "user",
        orgRole: "member",
        memberRole: "member",
        multiOrg: false,
      }),
    );

    expect(navHrefs()).toEqual(["/files"]);
  });
});
