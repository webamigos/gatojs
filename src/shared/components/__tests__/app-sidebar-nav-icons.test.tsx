import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import coreMessages from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";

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
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/nav-icons.generated", async () => {
  const { UsersIcon } = await import("lucide-react");
  return { navIcons: { users: UsersIcon } };
});
vi.mock("@/modules.client.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.client.generated")>();
  const item = (name: string, order: number) => ({
    href: `/${name}`,
    labelKey: name,
    icon: name,
    order,
  });
  return {
    ...original,
    clientModules: [
      {
        key: "fixture",
        nav: [item("users", 1), item("receipt", 2), item("constructor", 3)],
        routePrefixes: ["/users", "/receipt", "/constructor"],
      },
    ],
    gatoBranding: {},
  };
});

import { AppSidebar, SidebarProvider } from "../app-sidebar";

const messages = {
  ...coreMessages,
  fixture: { users: "Users", receipt: "Receipt", constructor: "Constructor" },
};

function serverHtml(): string {
  return renderToString(
    <TestIntlProvider locale="en" messages={messages}>
      <SidebarProvider>
        <AppSidebar
          accessContext={{
            userRole: "user",
            orgRole: "owner",
            multiOrg: false,
          }}
          userName="Ann Smith"
          userEmail="ann@example.com"
        />
      </SidebarProvider>
    </TestIntlProvider>,
  );
}

function iconClasses(href: string): string[] {
  const page = document.createElement("div");
  page.innerHTML = serverHtml();
  const icon = page.querySelector(`nav a[href="${href}"] svg`);
  return [...(icon?.classList ?? [])];
}

describe("the icons of the sidebar in the server HTML", () => {
  it("draws the icon of the generated map with the size classes", () => {
    const classes = iconClasses("/users");
    expect(classes).toContain("lucide-users");
    expect(classes).toEqual(expect.arrayContaining(["h-4", "w-4", "shrink-0"]));
  });

  it("draws the box icon for a name missing from the generated map", () => {
    const classes = iconClasses("/receipt");
    expect(classes).toContain("lucide-box");
    expect(classes).toEqual(expect.arrayContaining(["h-4", "w-4", "shrink-0"]));
  });

  it("draws the box icon for a missing name that every object has", () => {
    expect(iconClasses("/constructor")).toContain("lucide-box");
  });
});
