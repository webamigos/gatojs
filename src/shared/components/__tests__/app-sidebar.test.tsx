import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreMessages from "@/app/messages/pl.json";
import accountPl from "@/features/account/i18n/pl.json";
import dashboardPl from "@/features/dashboard/i18n/pl.json";
import organizationsPl from "@/features/organizations/i18n/pl.json";
import usersPl from "@/features/users/i18n/pl.json";
import type { AccessContext } from "@/shared/lib/auth/permissions";

const { mockSignOut, mockPush, mockRefresh, generatedBranding } = vi.hoisted(
  () => ({
    mockSignOut: vi.fn(),
    mockPush: vi.fn(),
    mockRefresh: vi.fn(),
    generatedBranding: {} as {
      logo?: { src: string; alt: string; width: number; height: number };
    },
  }),
);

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
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signOut: mockSignOut },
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
    gatoBranding: generatedBranding,
  };
});
vi.mock("@/nav-icons.generated", () => ({
  navIcons: {
    "layout-dashboard": () => <span data-icon="layout-dashboard" />,
    "user-cog": () => <span data-icon="user-cog" />,
  },
}));

vi.mock("@/shared/config/project", () => ({
  project: { name: "Sidebar Test Project", slug: "sidebar-test-project" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));

import { AppSidebar, MobileHeader, SidebarProvider } from "../app-sidebar";
import { SlotDevWrapper } from "../slot-dev-wrapper";

const messages = {
  ...coreMessages,
  dashboard: dashboardPl,
  account: accountPl,
  organizations: organizationsPl,
  users: usersPl,
};

const member: AccessContext = {
  userRole: "user",
  orgRole: "member",
  multiOrg: false,
};

function renderSidebar(
  accessContext: AccessContext = member,
  footer?: React.ReactNode,
) {
  return render(
    <TestIntlProvider locale="pl" messages={messages}>
      <SidebarProvider>
        <AppSidebar
          accessContext={accessContext}
          userName="Jan Kowalski"
          userEmail="jan@firma.pl"
          footer={footer}
        />
      </SidebarProvider>
    </TestIntlProvider>,
  );
}

const ACME_LOGO = { src: "/logo.svg", alt: "Acme", width: 120, height: 32 };

function renderMobileHeader() {
  return render(
    <TestIntlProvider locale="pl" messages={messages}>
      <SidebarProvider>
        <MobileHeader />
      </SidebarProvider>
    </TestIntlProvider>,
  );
}

describe("AppSidebar", () => {
  beforeEach(() => {
    mockSignOut.mockResolvedValue({});
    delete generatedBranding.logo;
  });

  it("member widzi pozycje z rejestru z etykietami z namespace modułu", () => {
    renderSidebar();

    const nav = screen.getByRole("navigation");
    const labels = Array.from(nav.querySelectorAll("a")).map(
      (link) => link.textContent,
    );
    expect(labels).toEqual(["Dashboard", "Konto"]);
    expect(nav.querySelector("a[href='/users']")).toBeNull();
  });

  it("pozycje mają ikony z nazw lucide zadeklarowanych w module", () => {
    renderSidebar();

    const nav = screen.getByRole("navigation");
    expect(nav.querySelector("[data-icon='layout-dashboard']")).not.toBeNull();
    expect(nav.querySelector("[data-icon='user-cog']")).not.toBeNull();
  });

  it("globalny admin widzi pozycję Użytkownicy", () => {
    renderSidebar({ ...member, userRole: "admin" });

    expect(
      screen.getByRole("navigation").querySelector("a[href='/users']"),
    ).not.toBeNull();
  });

  it("owner widzi Użytkownicy tylko przy MULTI_ORG", () => {
    const { unmount } = renderSidebar({ ...member, orgRole: "owner" });
    expect(
      screen.getByRole("navigation").querySelector("a[href='/users']"),
    ).toBeNull();
    unmount();

    renderSidebar({ ...member, orgRole: "owner", multiOrg: true });
    expect(
      screen.getByRole("navigation").querySelector("a[href='/users']"),
    ).not.toBeNull();
  });

  it("owner z MULTI_ORG widzi link Ustawienia organizacji i nic nie trafia na stderr", () => {
    const stderr = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    renderSidebar({ ...member, orgRole: "owner", multiOrg: true });

    expect(
      screen.getByRole("link", { name: "Ustawienia organizacji" }),
    ).toBeInTheDocument();
    expect(stderr).not.toHaveBeenCalled();
    stderr.mockRestore();
  });

  it("oznacza aktywną pozycję", () => {
    renderSidebar();

    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Konto" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("wylogowanie czyści sesję i przechodzi na logowanie przez locale-aware router", async () => {
    const user = userEvent.setup();
    renderSidebar();

    await user.click(screen.getByRole("button", { name: /Jan Kowalski/ }));
    await user.click(await screen.findByRole("button", { name: "Wyloguj" }));

    expect(mockSignOut).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/sign-in");
    expect(mockRefresh).toHaveBeenCalled();
  });
});

describe("AppSidebar footer", () => {
  beforeEach(() => {
    mockSignOut.mockResolvedValue({});
    delete generatedBranding.logo;
  });

  it("renders the footer below the user menu of the expanded sidebar", () => {
    renderSidebar(member, <p>Stopka modułu</p>);

    const footer = screen.getByText("Stopka modułu");
    const userMenu = screen.getByRole("button", { name: /Jan Kowalski/ });
    expect(
      userMenu.compareDocumentPosition(footer) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("hides the footer when the sidebar is collapsed", async () => {
    const user = userEvent.setup();
    renderSidebar(member, <p>Stopka modułu</p>);
    expect(screen.getByText("Stopka modułu")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Zwiń menu" }));

    expect(screen.queryByText("Stopka modułu")).toBeNull();
  });

  it("without a footer renders nothing after the user menu", () => {
    const { container } = renderSidebar();

    const userMenu = screen.getByRole("button", { name: /Jan Kowalski/ });
    const aside = container.querySelector("aside");
    expect(aside?.lastElementChild).toBe(userMenu);
  });
});

describe("branding logo", () => {
  beforeEach(() => {
    mockSignOut.mockResolvedValue({});
    delete generatedBranding.logo;
  });

  it("without a logo the expanded sidebar heading shows the project name and no image", () => {
    renderSidebar();

    expect(
      screen.getByRole("heading", { level: 1, name: "Sidebar Test Project" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("with a logo the expanded sidebar shows the logo image with its alt instead of the project name", () => {
    generatedBranding.logo = { ...ACME_LOGO };
    renderSidebar();

    const logo = screen.getByRole("img", { name: "Acme" });
    expect(logo).toHaveAttribute("alt", "Acme");
    expect(logo.getAttribute("src")).toContain("/logo.svg");
    expect(logo).toHaveAttribute("width", "120");
    expect(logo).toHaveAttribute("height", "32");
    expect(screen.queryByText("Sidebar Test Project")).toBeNull();
  });

  it("with a logo the collapsed sidebar shows neither the logo nor the project name", async () => {
    generatedBranding.logo = { ...ACME_LOGO };
    const user = userEvent.setup();
    renderSidebar();

    await user.click(screen.getByRole("button", { name: "Zwiń menu" }));

    expect(screen.queryByRole("img", { name: "Acme" })).toBeNull();
    expect(screen.queryByText("Sidebar Test Project")).toBeNull();
  });

  it("without a logo the mobile header heading shows the project name and no image", () => {
    renderMobileHeader();

    expect(
      screen.getByRole("heading", { level: 1, name: "Sidebar Test Project" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("with a logo the mobile header shows the logo image with its alt instead of the project name", () => {
    generatedBranding.logo = { ...ACME_LOGO };
    renderMobileHeader();

    const logo = screen.getByRole("img", { name: "Acme" });
    expect(logo).toHaveAttribute("alt", "Acme");
    expect(logo.getAttribute("src")).toContain("/logo.svg");
    expect(logo).toHaveAttribute("width", "120");
    expect(logo).toHaveAttribute("height", "32");
    expect(screen.queryByText("Sidebar Test Project")).toBeNull();
  });

  it("the logo alt comes from the config, not from the project name", () => {
    generatedBranding.logo = { ...ACME_LOGO, alt: "Globex Corporation" };
    renderMobileHeader();

    expect(
      screen.getByRole("img", { name: "Globex Corporation" }),
    ).toHaveAttribute("alt", "Globex Corporation");
    expect(
      screen.queryByRole("img", { name: "Sidebar Test Project" }),
    ).toBeNull();
  });
});

describe("AppSidebar footer with an empty development slot", () => {
  beforeEach(() => {
    mockSignOut.mockResolvedValue({});
    delete generatedBranding.logo;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function footerContainerOf(container: HTMLElement) {
    const userMenu = screen.getByRole("button", { name: /Jan Kowalski/ });
    const last = container.querySelector("aside")?.lastElementChild ?? null;
    return last === userMenu ? null : last;
  }

  it("renders no content in the footer in development when the slot has no contributions", () => {
    vi.stubEnv("NODE_ENV", "development");

    const { container } = renderSidebar(
      member,
      <SlotDevWrapper id="app.sidebar.footer">{null}</SlotDevWrapper>,
    );

    const footerContainer = footerContainerOf(container);
    expect(footerContainer?.childNodes.length ?? 0).toBe(0);
    expect(container.querySelector("[data-gato-slot]")).toBeNull();
  });

  it("keeps the slot wrapper around a real contribution in development", () => {
    vi.stubEnv("NODE_ENV", "development");

    const { container } = renderSidebar(
      member,
      <SlotDevWrapper id="app.sidebar.footer">
        <p>Stopka modułu</p>
      </SlotDevWrapper>,
    );

    expect(
      container.querySelector('[data-gato-slot="app.sidebar.footer"]'),
    ).not.toBeNull();
    expect(screen.getByText("Stopka modułu")).toBeInTheDocument();
  });

  it("renders no content in the footer in production when the slot has no contributions", () => {
    vi.stubEnv("NODE_ENV", "production");

    const { container } = renderSidebar(
      member,
      <SlotDevWrapper id="app.sidebar.footer">{null}</SlotDevWrapper>,
    );

    expect(footerContainerOf(container)?.childNodes.length ?? 0).toBe(0);
  });

  it("adds no wrapper around a contribution in production", () => {
    vi.stubEnv("NODE_ENV", "production");

    const { container } = renderSidebar(
      member,
      <SlotDevWrapper id="app.sidebar.footer">
        <p>Stopka modułu</p>
      </SlotDevWrapper>,
    );

    expect(container.querySelector("[data-gato-slot]")).toBeNull();
    expect(screen.getByText("Stopka modułu")).toBeInTheDocument();
  });
});

describe("AppSidebar organization switcher", () => {
  const withSwitcher = {
    organizationSwitcher: <button type="button">Acme switcher</button>,
  };

  function renderWithSwitcher(props: object = withSwitcher) {
    return render(
      <TestIntlProvider locale="pl" messages={messages}>
        <SidebarProvider>
          <MobileHeader />
          <AppSidebar
            accessContext={member}
            userName="Jan Kowalski"
            userEmail="jan@firma.pl"
            {...props}
          />
        </SidebarProvider>
      </TestIntlProvider>,
    );
  }

  beforeEach(() => {
    delete generatedBranding.logo;
  });

  it("is between the brand and the navigation", () => {
    renderWithSwitcher();

    const sidebar = within(screen.getByRole("complementary"));
    const switcher = sidebar.getByRole("button", { name: "Acme switcher" });
    expect(
      sidebar.getByRole("heading", { name: "Sidebar Test Project" }),
    ).toAppearBefore(switcher);
    expect(switcher).toAppearBefore(sidebar.getByRole("navigation"));
  });

  it("stays in the collapsed sidebar", async () => {
    const user = userEvent.setup();
    renderWithSwitcher();

    await user.click(screen.getByRole("button", { name: "Zwiń menu" }));

    expect(
      within(screen.getByRole("complementary")).getByRole("button", {
        name: "Acme switcher",
      }),
    ).toBeInTheDocument();
  });

  it("is also in the mobile drawer", async () => {
    const user = userEvent.setup();
    renderWithSwitcher();

    await user.click(screen.getByRole("button", { name: "Otwórz menu" }));

    const sidebars = screen.getAllByRole("complementary");
    expect(sidebars).toHaveLength(2);
    expect(
      within(sidebars[1]).getByRole("button", { name: "Acme switcher" }),
    ).toBeInTheDocument();
  });

  it("without a switcher nothing stands between the brand and the navigation", () => {
    renderWithSwitcher({});

    const navigation = screen.getByRole("navigation");
    expect(navigation.previousElementSibling).toContainElement(
      within(screen.getByRole("complementary")).getByRole("heading", {
        name: "Sidebar Test Project",
      }),
    );
  });
});
