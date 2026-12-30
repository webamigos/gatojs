import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import organizationsEn from "../../i18n/en.json";

vi.mock("@/i18n/routing", () => ({
  Link: () => null,
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock(
  "@/features/organizations/services/commands/enter-organization-command",
  () => ({ enterOrganizationCommand: vi.fn() }),
);
vi.mock("@/shared/lib/auth/client", () => ({ authClient: {} }));
vi.mock("@/modules.client.generated", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules.client.generated")>()),
  clientModules: [],
  gatoBranding: {},
}));

import {
  AppSidebar,
  MobileHeader,
  SidebarProvider,
} from "@/shared/components/app-sidebar";
import { OrgSwitcher } from "../org-switcher";

afterEach(() => {
  document.cookie = "sidebar=; Path=/; Max-Age=0";
});

describe("OrgSwitcher in the drawer of a narrow sidebar", () => {
  it("shows the full name of the organization, and the narrow sidebar its initials", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider
        locale="en"
        messages={{ ...coreEn, organizations: organizationsEn }}
      >
        <SidebarProvider>
          <MobileHeader />
          <AppSidebar
            accessContext={{
              userRole: "user",
              orgRole: "member",
              multiOrg: true,
            }}
            userName="Ann Smith"
            userEmail="ann@acme.example"
            organizationSwitcher={
              <OrgSwitcher
                organizations={[
                  { id: "org-1", name: "Acme Demo", isMember: true },
                  { id: "org-2", name: "Globex", isMember: true },
                ]}
                activeOrganizationId="org-1"
              />
            }
          />
        </SidebarProvider>
      </TestIntlProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Collapse menu" }));
    expect(
      screen.getByRole("button", { name: "Organization: Acme Demo" }),
    ).toHaveTextContent(/^AD$/);
    await user.click(screen.getByRole("button", { name: "Open menu" }));

    const sidebars = screen.getAllByRole("complementary");
    expect(sidebars).toHaveLength(2);
    const switcher = within(sidebars[1]).getByRole("button", {
      name: "Organization: Acme Demo",
    });
    expect(switcher).toHaveTextContent(/^Acme Demo$/);
    expect(switcher).not.toHaveAttribute("title");
  });
});
