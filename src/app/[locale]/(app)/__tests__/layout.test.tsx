import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TestIntlProvider } from "@/test/intl";
import plMessages from "@/app/messages/pl.json";

const {
  mockGetOrgContext,
  mockRedirect,
  mockGetCurrentUserWithImpersonation,
  mockEnv,
  sidebarProps,
  bannerProps,
  switcherProps,
  slotProps,
  headerActions,
  mockGetSwitchableOrganizations,
} = vi.hoisted(() => ({
  mockGetOrgContext: vi.fn(),
  mockRedirect: vi.fn((args: unknown) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { args });
  }),
  mockGetCurrentUserWithImpersonation: vi.fn(),
  mockEnv: { MULTI_ORG: false },
  sidebarProps: vi.fn(),
  bannerProps: vi.fn(),
  switcherProps: vi.fn(),
  slotProps: vi.fn(),
  headerActions: { contributed: true },
  mockGetSwitchableOrganizations: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("@/i18n/routing", () => ({ redirect: mockRedirect }));
vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/auth/helpers", () => ({
  getCurrentUserWithImpersonation: mockGetCurrentUserWithImpersonation,
}));
vi.mock("@/shared/lib/auth/org-context", async () => {
  class NoOrganizationError extends Error {}
  return { NoOrganizationError, getOrgContext: mockGetOrgContext };
});
vi.mock("@/shared/components/app-sidebar", () => ({
  SidebarProvider: ({ children }: { children: React.ReactNode }) => children,
  MobileHeader: () => null,
  AppSidebar: (props: { organizationSwitcher?: React.ReactNode }) => {
    sidebarProps(props);
    return (
      <aside>
        <nav>sidebar</nav>
        {props.organizationSwitcher}
      </aside>
    );
  },
}));
vi.mock("@/features/users/components/impersonation-banner", () => ({
  ImpersonationBanner: (props: unknown) => {
    bannerProps(props);
    return null;
  },
}));
vi.mock("@/features/organizations/components/org-switcher", () => ({
  OrgSwitcher: (props: unknown) => {
    switcherProps(props);
    return <div>switcher</div>;
  },
}));
vi.mock("@/shared/components/slot", () => ({
  Slot: (props: unknown) => {
    slotProps(props);
    return headerActions.contributed ? <div>header actions</div> : null;
  },
}));
vi.mock(
  "@/features/organizations/services/queries/switchable-organizations-query",
  () => ({ getSwitchableOrganizationsQuery: mockGetSwitchableOrganizations }),
);

import { NoOrganizationError } from "@/shared/lib/auth/org-context";
import { Slot } from "@/shared/components/slot";
import AppLayout from "../layout";

const params = Promise.resolve({ locale: "en" });

function renderLayout(layout: React.ReactNode) {
  return render(
    <TestIntlProvider locale="pl" messages={plMessages}>
      {layout}
    </TestIntlProvider>,
  );
}

const SERVICE_CONTEXT = {
  userId: "sa-1",
  organizationId: "org-9",
  orgRole: "owner",
  userRole: "superadmin",
  serviceMode: true,
};
const MEMBER_CONTEXT = {
  userId: "u1",
  organizationId: "org-1",
  orgRole: "member",
  userRole: "user",
  serviceMode: false,
};
const SWITCHABLE_ORGANIZATIONS = [
  { id: "org-1", name: "Pierwsza", isMember: true },
  { id: "org-2", name: "Druga", isMember: true },
];

describe("(app) layout", () => {
  beforeEach(() => {
    mockEnv.MULTI_ORG = false;
    headerActions.contributed = true;
    mockGetOrgContext.mockResolvedValue(MEMBER_CONTEXT);
    mockGetSwitchableOrganizations.mockResolvedValue(SWITCHABLE_ORGANIZATIONS);
    mockGetCurrentUserWithImpersonation.mockResolvedValue({
      user: { id: "u1", name: "Jan", email: "jan@firma.pl" },
      impersonatedBy: null,
      expiresAt: null,
      impersonationReason: null,
    });
  });

  it("użytkownik bez członkostwa → przekierowanie na /no-organization, nie 500", async () => {
    mockGetOrgContext.mockRejectedValue(new NoOrganizationError());

    await expect(AppLayout({ children: "treść", params })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/no-organization",
      locale: "en",
    });
  });

  it("inne błędy nie są połykane", async () => {
    mockGetOrgContext.mockRejectedValue(new Error("db down"));

    await expect(AppLayout({ children: "treść", params })).rejects.toThrow(
      "db down",
    );
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("brak użytkownika w sesji → przekierowanie na /sign-in", async () => {
    mockGetCurrentUserWithImpersonation.mockResolvedValue({
      user: null,
      impersonatedBy: null,
    });

    await expect(AppLayout({ children: "treść", params })).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(mockRedirect).toHaveBeenCalledWith({
      href: "/sign-in",
      locale: "en",
    });
  });

  it("członek widzi zawartość w powłoce z sidebarem", async () => {
    renderLayout(await AppLayout({ children: <p>treść</p>, params }));

    expect(screen.getByText("treść")).toBeInTheDocument();
    expect(screen.getByText("sidebar")).toBeInTheDocument();
  });

  it("przekazuje do sidebara role z kontekstu organizacji i flagę MULTI_ORG", async () => {
    mockEnv.MULTI_ORG = true;
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
    });

    renderLayout(await AppLayout({ children: null, params }));

    expect(sidebarProps).toHaveBeenCalledWith({
      accessContext: { userRole: "user", orgRole: "owner", multiOrg: true },
      userName: "Jan",
      userEmail: "jan@firma.pl",
      footer: expect.anything(),
      organizationSwitcher: expect.anything(),
    });
    expect(screen.getByText("switcher")).toBeInTheDocument();
  });

  it("passes the member role of the organization context to the sidebar", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      memberRole: "accountant",
    });

    renderLayout(await AppLayout({ children: null, params }));

    expect(sidebarProps).toHaveBeenLastCalledWith({
      accessContext: {
        userRole: "user",
        orgRole: "member",
        memberRole: "accountant",
        multiOrg: false,
      },
      userName: "Jan",
      userEmail: "jan@firma.pl",
      footer: expect.anything(),
      organizationSwitcher: expect.anything(),
    });
  });

  it("passes the member role to the sidebar footer slot viewer", async () => {
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      memberRole: "accountant",
    });

    renderLayout(await AppLayout({ children: null, params }));

    const { footer } = sidebarProps.mock.calls.at(-1)?.[0] as {
      footer: React.ReactElement<Record<string, unknown>>;
    };
    expect(footer.props.viewer).toEqual({
      userRole: "user",
      orgRole: "member",
      memberRole: "accountant",
      multiOrg: false,
    });
  });

  it("przekazuje do sidebara stopkę ze slotu app.sidebar.footer z organizacją i tym samym widzem", async () => {
    mockEnv.MULTI_ORG = true;
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      orgRole: "owner",
    });

    renderLayout(await AppLayout({ children: null, params }));

    const { footer } = sidebarProps.mock.calls[0][0] as {
      footer: React.ReactElement<Record<string, unknown>>;
    };
    expect(footer.type).toBe(Slot);
    expect(footer.props).toEqual({
      id: "app.sidebar.footer",
      context: { organizationId: "org-1" },
      viewer: { userRole: "user", orgRole: "owner", multiOrg: true },
    });
  });

  it("przełącznik dostaje aktywną organizację z kontekstu i listę z query", async () => {
    mockEnv.MULTI_ORG = true;
    mockGetOrgContext.mockResolvedValue({
      ...MEMBER_CONTEXT,
      organizationId: "org-2",
    });

    renderLayout(await AppLayout({ children: null, params }));

    expect(switcherProps).toHaveBeenCalledWith(
      expect.objectContaining({
        organizations: [
          { id: "org-1", name: "Pierwsza", isMember: true },
          { id: "org-2", name: "Druga", isMember: true },
        ],
        activeOrganizationId: "org-2",
        canCreateOrganization: true,
      }),
    );
  });

  it("MULTI_ORG=false → przełącznik bez tworzenia organizacji", async () => {
    renderLayout(await AppLayout({ children: null, params }));

    expect(switcherProps).toHaveBeenCalledWith(
      expect.objectContaining({
        activeOrganizationId: "org-1",
        canCreateOrganization: false,
      }),
    );
  });

  it("superadmin w trybie serwisowym dostaje w przełączniku organizację serwisowaną", async () => {
    mockGetOrgContext.mockResolvedValue({
      userId: "sa-1",
      organizationId: "org-9",
      orgRole: "owner",
      userRole: "superadmin",
      serviceMode: true,
    });
    mockGetSwitchableOrganizations.mockResolvedValue([
      { id: "org-1", name: "Pierwsza", isMember: false },
      { id: "org-9", name: "Klient", isMember: false },
    ]);

    renderLayout(await AppLayout({ children: null, params }));

    expect(switcherProps).toHaveBeenCalledWith(
      expect.objectContaining({
        organizations: [
          { id: "org-1", name: "Pierwsza", isMember: false },
          { id: "org-9", name: "Klient", isMember: false },
        ],
        activeOrganizationId: "org-9",
      }),
    );
  });

  it("baner impersonacji jest aktywny tylko dla sesji impersonowanej", async () => {
    mockGetCurrentUserWithImpersonation.mockResolvedValue({
      user: { id: "u2", name: "", email: "u2@firma.pl" },
      impersonatedBy: "admin-1",
      expiresAt: new Date("2026-12-12T12:30:00.000Z"),
      impersonationReason: "TICKET-42",
    });

    renderLayout(await AppLayout({ children: null, params }));

    expect(bannerProps).toHaveBeenCalledWith(
      expect.objectContaining({ active: true, userName: "u2@firma.pl" }),
    );
  });

  it("passes the reason and the expiry as an ISO string to the impersonation banner", async () => {
    mockGetCurrentUserWithImpersonation.mockResolvedValue({
      user: { id: "u2", name: "Anna Nowak", email: "u2@firma.pl" },
      impersonatedBy: "admin-1",
      expiresAt: new Date("2026-12-12T12:30:00.000Z"),
      impersonationReason: "TICKET-42",
    });

    renderLayout(await AppLayout({ children: null, params }));

    expect(bannerProps).toHaveBeenLastCalledWith({
      active: true,
      userName: "Anna Nowak",
      reason: "TICKET-42",
      expiresAt: "2026-12-12T12:30:00.000Z",
    });
  });

  it("passes a null reason through when the session has none", async () => {
    mockGetCurrentUserWithImpersonation.mockResolvedValue({
      user: { id: "u2", name: "Anna Nowak", email: "u2@firma.pl" },
      impersonatedBy: "admin-1",
      expiresAt: new Date("2026-12-12T12:30:00.000Z"),
      impersonationReason: null,
    });

    renderLayout(await AppLayout({ children: null, params }));

    expect(bannerProps).toHaveBeenLastCalledWith(
      expect.objectContaining({ active: true, reason: null }),
    );
  });

  it("the banner is inactive and carries no reason when the session is not impersonated", async () => {
    renderLayout(await AppLayout({ children: null, params }));

    const props = bannerProps.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(props.active).toBe(false);
    expect(props.reason ?? null).toBeNull();
  });

  it("the banner props are exactly active, userName, reason and expiresAt, with no server command", async () => {
    mockGetCurrentUserWithImpersonation.mockResolvedValue({
      user: { id: "u2", name: "", email: "u2@firma.pl" },
      impersonatedBy: "admin-1",
      expiresAt: new Date("2026-12-12T12:30:00.000Z"),
      impersonationReason: "TICKET-42",
    });

    renderLayout(await AppLayout({ children: null, params }));

    const props = bannerProps.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(Object.keys(props).sort()).toEqual([
      "active",
      "expiresAt",
      "reason",
      "userName",
    ]);
  });

  describe("pasek trybu serwisowego", () => {
    it("serviceMode: true → pasek z nazwą aktywnej organizacji z listy przełącznika", async () => {
      mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);
      mockGetSwitchableOrganizations.mockResolvedValue([
        { id: "org-1", name: "Pierwsza", isMember: false },
        { id: "org-9", name: "Klient", isMember: false },
        { id: "org-5", name: "Ostatnia", isMember: false },
      ]);

      renderLayout(await AppLayout({ children: null, params }));

      expect(screen.getByText("Tryb serwisowy: Klient")).toBeInTheDocument();
      expect(
        screen.queryByText("Tryb serwisowy: Pierwsza"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText("Tryb serwisowy: Ostatnia"),
      ).not.toBeInTheDocument();
    });

    it("nazwa paska idzie za organizationId z kontekstu", async () => {
      mockGetOrgContext.mockResolvedValue({
        ...SERVICE_CONTEXT,
        organizationId: "org-1",
      });
      mockGetSwitchableOrganizations.mockResolvedValue([
        { id: "org-1", name: "Pierwsza", isMember: false },
        { id: "org-9", name: "Klient", isMember: false },
      ]);

      renderLayout(await AppLayout({ children: null, params }));

      expect(screen.getByText("Tryb serwisowy: Pierwsza")).toBeInTheDocument();
      expect(
        screen.queryByText("Tryb serwisowy: Klient"),
      ).not.toBeInTheDocument();
    });

    it("serviceMode: false → brak paska trybu serwisowego", async () => {
      mockGetOrgContext.mockResolvedValue({
        ...SERVICE_CONTEXT,
        serviceMode: false,
      });
      mockGetSwitchableOrganizations.mockResolvedValue([
        { id: "org-9", name: "Klient", isMember: true },
      ]);

      renderLayout(await AppLayout({ children: null, params }));

      expect(screen.queryByText(/Tryb serwisowy/)).not.toBeInTheDocument();
    });

    it("członek organizacji nie widzi paska trybu serwisowego", async () => {
      renderLayout(await AppLayout({ children: null, params }));

      expect(screen.queryByText(/Tryb serwisowy/)).not.toBeInTheDocument();
    });

    it("aktywnej organizacji brak na liście przełącznika → pasek bez nazwy innej organizacji", async () => {
      mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);
      mockGetSwitchableOrganizations.mockResolvedValue([
        { id: "org-1", name: "Pierwsza", isMember: false },
      ]);

      renderLayout(await AppLayout({ children: null, params }));

      const banner = screen.getByText(/^Tryb serwisowy:/);
      expect(banner.textContent?.trim()).toBe("Tryb serwisowy:");
      expect(screen.queryByText(/Pierwsza/)).not.toBeInTheDocument();
    });
  });

  describe("app.header.actions slot", () => {
    it("renders the slot with the active organization and the member's viewer", async () => {
      renderLayout(await AppLayout({ children: null, params }));

      expect(slotProps).toHaveBeenCalledTimes(1);
      expect(slotProps).toHaveBeenCalledWith({
        id: "app.header.actions",
        context: { organizationId: "org-1" },
        viewer: { userRole: "user", orgRole: "member", multiOrg: false },
      });
    });

    it("the viewer follows the org role and MULTI_ORG", async () => {
      mockEnv.MULTI_ORG = true;
      mockGetOrgContext.mockResolvedValue({
        ...MEMBER_CONTEXT,
        organizationId: "org-2",
        orgRole: "owner",
      });

      renderLayout(await AppLayout({ children: null, params }));

      expect(slotProps).toHaveBeenCalledWith({
        id: "app.header.actions",
        context: { organizationId: "org-2" },
        viewer: { userRole: "user", orgRole: "owner", multiOrg: true },
      });
    });

    it("a superadmin in service mode gets the serviced organization and the superadmin role", async () => {
      mockGetOrgContext.mockResolvedValue(SERVICE_CONTEXT);

      renderLayout(await AppLayout({ children: null, params }));

      expect(slotProps).toHaveBeenCalledWith({
        id: "app.header.actions",
        context: { organizationId: "org-9" },
        viewer: { userRole: "superadmin", orgRole: "owner", multiOrg: false },
      });
    });

    it("a contribution sits in its own row at the top of main, before the page", async () => {
      renderLayout(await AppLayout({ children: <p>treść</p>, params }));

      const main = screen.getByRole("main");
      const action = screen.getByText("header actions");
      const row = action.closest('[data-slot="app-header-actions"]');
      expect(main.firstElementChild).toBe(row);
      expect(row).not.toContainElement(screen.getByText("treść"));
      expect(action).toAppearBefore(screen.getByText("treść"));
      expect(row).toHaveTextContent(/^header actions$/);
    });

    it("without a contribution main has nothing but the page", async () => {
      headerActions.contributed = false;

      renderLayout(await AppLayout({ children: <p>treść</p>, params }));

      const content = screen.getByText("treść");
      const filled = Array.from(screen.getByRole("main").children).filter(
        (child) => child.childNodes.length > 0,
      );
      expect(filled).toEqual([content]);
    });
  });

  it("the organization switcher is rendered once, in the sidebar and not in main", async () => {
    renderLayout(await AppLayout({ children: <p>treść</p>, params }));

    const switcher = screen.getByText("switcher");
    expect(screen.getByRole("complementary")).toContainElement(switcher);
    expect(screen.getByRole("main")).not.toContainElement(switcher);
  });
});
