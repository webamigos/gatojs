import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import {
  menuEntries,
  mobileDrawerOf,
  openUserMenu,
  openUserMenuInMobileDrawer,
  OWNER,
} from "./user-menu-test-kit";

const { mockSignOut } = vi.hoisted(() => ({ mockSignOut: vi.fn() }));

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
  authClient: { signOut: mockSignOut },
}));
vi.mock("@/nav-icons.generated", () => ({ navIcons: {} }));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.data.generated")>();
  const { coreModulesWithBilling } = await import("./user-menu-test-kit");
  return { ...original, modules: coreModulesWithBilling(original.modules) };
});
vi.mock("@/modules.client.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/modules.client.generated")>();
  const { userMenuSlotsWithBilling } = await import("./user-menu-test-kit");
  return {
    ...original,
    clientModuleSlots: userMenuSlotsWithBilling(original.clientModuleSlots),
  };
});

describe("user menu of the app sidebar with the default config", () => {
  beforeEach(() => {
    mockSignOut.mockResolvedValue({});
  });

  it("shows the email, then Billing, the Account link to /account and Sign out in en", async () => {
    const { menu } = await openUserMenu("en");

    const account = await within(menu).findByRole("link", { name: "Account" });
    expect(account).toHaveAttribute("href", "/account");
    expect(menuEntries(menu)).toEqual(["Billing", "Account", "Sign out"]);
    const email = within(menu).getByText("jan@example.com");
    expect(
      email.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("labels the Account link Konto and Sign out Wyloguj in pl", async () => {
    const { menu } = await openUserMenu("pl");

    const account = await within(menu).findByRole("link", { name: "Konto" });
    expect(account).toHaveAttribute("href", "/account");
    expect(menuEntries(menu)).toEqual(["Billing", "Konto", "Wyloguj"]);
  });

  it("renders the account link exactly once in the menu", async () => {
    const { menu } = await openUserMenu("en");

    await within(menu).findByRole("link", { name: "Account" });
    expect(within(menu).getAllByRole("link", { name: "Account" })).toHaveLength(
      1,
    );
  });

  it("closes the menu after a click on the Account link", async () => {
    const { user, menu } = await openUserMenu("en");

    await user.click(
      await within(menu).findByRole("link", { name: "Account" }),
    );

    await waitFor(() => {
      expect(screen.queryByText("jan@example.com")).toBeNull();
    });
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("closes the menu when a project contribution calls closeMenu", async () => {
    const { user, menu } = await openUserMenu("en");

    await user.click(
      await within(menu).findByRole("link", { name: "Billing" }),
    );

    await waitFor(() => {
      expect(screen.queryByText("jan@example.com")).toBeNull();
    });
  });

  it("hides an owner-only contribution from a member", async () => {
    const { menu } = await openUserMenu("en");

    await within(menu).findByRole("link", { name: "Billing" });
    expect(
      within(menu).queryByRole("link", { name: "Owner tools" }),
    ).toBeNull();
  });

  it("shows an owner-only contribution to an owner, after Billing and before Account", async () => {
    const { menu } = await openUserMenu("en", OWNER);

    await within(menu).findByRole("link", { name: "Owner tools" });
    await within(menu).findByRole("link", { name: "Account" });
    expect(menuEntries(menu)).toEqual([
      "Billing",
      "Owner tools",
      "Account",
      "Sign out",
    ]);
  });

  it("closes the mobile drawer after a click on the Account link in the drawer's user menu", async () => {
    const { user, container, menu } = await openUserMenuInMobileDrawer();
    expect(
      screen.getAllByRole("button", { name: "Close menu" }).length,
    ).toBeGreaterThan(0);

    await user.click(
      await within(menu).findByRole("link", { name: "Account" }),
    );

    await waitFor(() => {
      expect(mobileDrawerOf(container)).toBeNull();
    });
    expect(screen.queryByRole("button", { name: "Close menu" })).toBeNull();
    expect(screen.queryByText("jan@example.com")).toBeNull();
  });
});
