import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import organizationsEn from "../../i18n/en.json";
import organizationsPl from "../../i18n/pl.json";
import type { SwitchableOrganization } from "../../contracts/organization-switcher.types";

const { mockEnterOrganization, mockRefresh, mockToastError, mockCreate } =
  vi.hoisted(() => ({
    mockCreate: vi.fn(),
    mockEnterOrganization: vi.fn(),
    mockRefresh: vi.fn(),
    mockToastError: vi.fn(),
  }));

vi.mock("@/i18n/routing", () => ({
  Link: () => null,
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: mockRefresh }),
}));
vi.mock(
  "@/features/organizations/services/commands/enter-organization-command",
  () => ({ enterOrganizationCommand: mockEnterOrganization }),
);
vi.mock("sonner", () => ({
  toast: { error: mockToastError, success: vi.fn() },
}));
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { organization: { setActive: vi.fn(), create: mockCreate } },
}));

import { SidebarProvider, useSidebar } from "@/shared/components/app-sidebar";
import { OrgSwitcher } from "../org-switcher";

const ACME: SwitchableOrganization = {
  id: "org-1",
  name: "Acme",
  isMember: true,
};
const GLOBEX: SwitchableOrganization = {
  id: "org-2",
  name: "Globex",
  isMember: false,
};
const MESSAGES = {
  en: { ...coreEn, organizations: organizationsEn },
  pl: { ...corePl, organizations: organizationsPl },
};

function SidebarProbe() {
  const { mobileOpen, setMobileOpen, setCollapsed } = useSidebar();
  return (
    <>
      <button type="button" onClick={() => setCollapsed(true)}>
        collapse
      </button>
      <button type="button" onClick={() => setMobileOpen(true)}>
        open drawer
      </button>
      <p>{mobileOpen ? "drawer is open" : "drawer is closed"}</p>
    </>
  );
}

function renderSwitcher({
  organizations = [ACME, GLOBEX],
  activeOrganizationId = "org-1",
  canCreateOrganization,
  locale = "en",
}: {
  organizations?: SwitchableOrganization[];
  activeOrganizationId?: string;
  canCreateOrganization?: boolean;
  locale?: "en" | "pl";
} = {}) {
  return render(
    <TestIntlProvider locale={locale} messages={MESSAGES[locale]}>
      <SidebarProvider>
        <SidebarProbe />
        <section aria-label="switcher area">
          <OrgSwitcher
            organizations={organizations}
            activeOrganizationId={activeOrganizationId}
            canCreateOrganization={canCreateOrganization}
          />
        </section>
      </SidebarProvider>
    </TestIntlProvider>,
  );
}

async function openMenu(user: UserEvent, name: string) {
  await user.click(screen.getByRole("button", { name }));
  return within(await screen.findByRole("menu"));
}

async function chooseOrganization(user: UserEvent, name: string) {
  const menu = await openMenu(user, "Organization: Acme");
  await user.click(menu.getByRole("menuitemradio", { name }));
}

describe("OrgSwitcher", () => {
  beforeEach(() => {
    mockEnterOrganization.mockResolvedValue({ success: true });
  });

  it("brak organizacji → brak przełącznika", () => {
    renderSwitcher({ organizations: [], activeOrganizationId: "" });

    expect(
      screen.getByRole("region", { name: "switcher area" }),
    ).toBeEmptyDOMElement();
  });

  it("jedna organizacja → brak przełącznika", () => {
    renderSwitcher({ organizations: [ACME], canCreateOrganization: false });

    expect(
      screen.getByRole("region", { name: "switcher area" }),
    ).toBeEmptyDOMElement();
  });

  it.each([
    ["en", "Organization", "Organization: Globex"],
    ["pl", "Organizacja", "Organizacja: Globex"],
  ] as const)(
    "is one button in %s that shows and names the active organization",
    (locale, group, name) => {
      renderSwitcher({
        activeOrganizationId: "org-2",
        canCreateOrganization: true,
        locale,
      });

      const buttons = within(
        screen.getByRole("group", { name: group }),
      ).getAllByRole("button");
      expect(buttons).toHaveLength(1);
      expect(buttons[0]).toHaveAccessibleName(name);
      expect(buttons[0]).toHaveTextContent(/^Globex$/);
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    },
  );

  it("lists the organizations as radio items with the active one checked", async () => {
    const user = userEvent.setup();
    renderSwitcher();

    const menu = await openMenu(user, "Organization: Acme");

    expect(
      menu.getAllByRole("menuitemradio").map((item) => item.textContent),
    ).toEqual(["Acme", "Globex"]);
    expect(menu.getByRole("menuitemradio", { name: "Acme" })).toBeChecked();
    expect(
      menu.getByRole("menuitemradio", { name: "Globex" }),
    ).not.toBeChecked();
  });

  it("wybór organizacji → enterOrganizationCommand z jej id i odświeżenie", async () => {
    const user = userEvent.setup();
    renderSwitcher();

    await chooseOrganization(user, "Globex");

    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    expect(mockEnterOrganization.mock.calls).toEqual([["org-2"]]);
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it("choosing the active organization calls nothing", async () => {
    const user = userEvent.setup();
    renderSwitcher();

    await chooseOrganization(user, "Acme");

    expect(mockEnterOrganization).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it("is disabled until the command answers", async () => {
    const answer = Promise.withResolvers<{ success: boolean }>();
    mockEnterOrganization.mockReturnValue(answer.promise);
    const user = userEvent.setup();
    renderSwitcher();

    await chooseOrganization(user, "Globex");

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Organization: Acme" }),
      ).toBeDisabled(),
    );
    expect(mockRefresh).not.toHaveBeenCalled();

    answer.resolve({ success: true });

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Organization: Acme" }),
      ).toBeEnabled(),
    );
  });

  it("odmowa komendy → toast z błędem i bez odświeżenia", async () => {
    mockEnterOrganization.mockResolvedValue({
      success: false,
      error: "No access to this organization",
    });
    const user = userEvent.setup();
    renderSwitcher();

    await chooseOrganization(user, "Globex");

    await waitFor(() =>
      expect(mockToastError.mock.calls).toEqual([
        ["No access to this organization"],
      ]),
    );
    expect(mockRefresh).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Organization: Acme" }),
      ).toBeEnabled(),
    );
  });

  it("a refusal without a message shows the generic error", async () => {
    mockEnterOrganization.mockResolvedValue({ success: false });
    const user = userEvent.setup();
    renderSwitcher();

    await chooseOrganization(user, "Globex");

    await waitFor(() =>
      expect(mockToastError.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
  });

  it("wyjątek komendy → toast z błędem i bez odświeżenia", async () => {
    mockEnterOrganization.mockRejectedValue(new Error("network down"));
    const user = userEvent.setup();
    renderSwitcher();

    await chooseOrganization(user, "Globex");

    await waitFor(() =>
      expect(mockToastError.mock.calls).toEqual([
        ["Something went wrong. Please try again."],
      ]),
    );
    expect(mockRefresh).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Organization: Acme" }),
      ).toBeEnabled(),
    );
  });

  it("ends the menu with Create organization, which opens the dialog", async () => {
    const user = userEvent.setup();
    renderSwitcher({ canCreateOrganization: true });

    const menu = await openMenu(user, "Organization: Acme");
    const create = menu.getByRole("menuitem", { name: "Create organization" });
    const separator = menu.getByRole("separator");
    expect(menu.getByRole("menuitemradio", { name: "Globex" })).toAppearBefore(
      separator,
    );
    expect(separator).toAppearBefore(create);
    await user.click(create);

    const dialog = await screen.findByRole("dialog", {
      name: "Create organization",
    });
    expect(within(dialog).getByLabelText("Organization name")).toBeVisible();
    expect(mockEnterOrganization).not.toHaveBeenCalled();
  });

  it.each([undefined, false])(
    "with canCreateOrganization %s the menu has only the organizations",
    async (canCreateOrganization) => {
      const user = userEvent.setup();
      renderSwitcher({ canCreateOrganization });

      const menu = await openMenu(user, "Organization: Acme");

      expect(menu.getAllByRole("menuitemradio")).toHaveLength(2);
      expect(menu.queryByRole("menuitem")).not.toBeInTheDocument();
      expect(menu.queryByText("Create organization")).not.toBeInTheDocument();
      expect(menu.queryByRole("separator")).not.toBeInTheDocument();
    },
  );

  it("one organization with the right to create shows it checked next to Create organization", async () => {
    const user = userEvent.setup();
    renderSwitcher({ organizations: [ACME], canCreateOrganization: true });

    const menu = await openMenu(user, "Organization: Acme");

    const organizations = menu.getAllByRole("menuitemradio");
    expect(organizations).toHaveLength(1);
    expect(organizations[0]).toHaveTextContent(/^Acme$/);
    expect(organizations[0]).toBeChecked();
    expect(
      menu.getByRole("menuitem", { name: "Create organization" }),
    ).toBeInTheDocument();
  });

  it("an active organization that is not on the list leaves the button named Organization", async () => {
    const user = userEvent.setup();
    renderSwitcher({ activeOrganizationId: "org-9" });

    expect(
      screen.getByRole("button", { name: "Organization" }),
    ).toHaveTextContent(/^Organization$/);

    const menu = await openMenu(user, "Organization");
    for (const item of menu.getAllByRole("menuitemradio")) {
      expect(item).not.toBeChecked();
    }
  });

  it("in a collapsed sidebar shows the initials and keeps the full name", async () => {
    const user = userEvent.setup();
    renderSwitcher({
      organizations: [{ ...ACME, name: "Acme Demo" }, GLOBEX],
    });

    await user.click(screen.getByRole("button", { name: "collapse" }));

    const button = screen.getByRole("button", {
      name: "Organization: Acme Demo",
    });
    expect(button).toHaveTextContent(/^AD$/);
    expect(button).toHaveAttribute("title", "Organization: Acme Demo");
  });

  it("a successful switch closes the mobile drawer", async () => {
    const user = userEvent.setup();
    renderSwitcher();
    await user.click(screen.getByRole("button", { name: "open drawer" }));
    expect(screen.getByText("drawer is open")).toBeInTheDocument();

    await chooseOrganization(user, "Globex");

    expect(await screen.findByText("drawer is closed")).toBeInTheDocument();
  });

  it.each([
    [
      "refused",
      () => mockEnterOrganization.mockResolvedValue({ success: false }),
    ],
    [
      "failed",
      () => mockEnterOrganization.mockRejectedValue(new Error("network down")),
    ],
  ])("a %s switch leaves the mobile drawer open", async (_case, arrange) => {
    arrange();
    const user = userEvent.setup();
    renderSwitcher();
    await user.click(screen.getByRole("button", { name: "open drawer" }));

    await chooseOrganization(user, "Globex");

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Organization: Acme" }),
      ).toBeEnabled(),
    );
    expect(screen.getByText("drawer is open")).toBeInTheDocument();
  });

  async function openCreateDialog(user: UserEvent) {
    const menu = await openMenu(user, "Organization: Acme");
    await user.click(
      menu.getByRole("menuitem", { name: "Create organization" }),
    );
    return screen.findByRole("dialog", { name: "Create organization" });
  }

  it("creating an organization closes the dialog and the mobile drawer", async () => {
    mockCreate.mockResolvedValue({ data: { id: "org-3" }, error: null });
    const user = userEvent.setup();
    renderSwitcher({ canCreateOrganization: true });
    await user.click(screen.getByRole("button", { name: "open drawer" }));
    const dialog = await openCreateDialog(user);

    await user.type(
      within(dialog).getByLabelText("Organization name"),
      "Initech{Enter}",
    );

    expect(await screen.findByText("drawer is closed")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("a refused creation leaves the dialog and the mobile drawer open", async () => {
    mockCreate.mockResolvedValue({
      data: null,
      error: { code: "X", message: "x", status: 400 },
    });
    const user = userEvent.setup();
    renderSwitcher({ canCreateOrganization: true });
    await user.click(screen.getByRole("button", { name: "open drawer" }));
    const dialog = await openCreateDialog(user);

    await user.type(
      within(dialog).getByLabelText("Organization name"),
      "Initech{Enter}",
    );

    await waitFor(() => expect(mockToastError).toHaveBeenCalledTimes(1));
    expect(screen.getByText("drawer is open")).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
  });

  it("closing the dialog returns the focus to the switcher", async () => {
    const user = userEvent.setup();
    renderSwitcher({ canCreateOrganization: true });
    await openCreateDialog(user);

    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Organization: Acme" }),
      ).toHaveFocus(),
    );
  });

  it("the menu closes after a choice", async () => {
    const user = userEvent.setup();
    renderSwitcher();
    await chooseOrganization(user, "Globex");
    await waitFor(() =>
      expect(screen.queryByRole("menu")).not.toBeInTheDocument(),
    );
  });

  it("an expanded sidebar gives the button no title", () => {
    renderSwitcher();
    expect(
      screen.getByRole("button", { name: "Organization: Acme" }),
    ).not.toHaveAttribute("title");
  });
});
