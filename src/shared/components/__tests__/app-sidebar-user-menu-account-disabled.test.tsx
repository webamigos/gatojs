import { beforeEach, describe, expect, it, vi } from "vitest";
import { within } from "@testing-library/react";
import { menuEntries, openUserMenu } from "./user-menu-test-kit";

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
vi.mock("@/gato.config", () => ({
  default: { modules: { account: { enabled: false } } },
}));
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

describe("user menu of the app sidebar with the account module disabled", () => {
  beforeEach(() => {
    mockSignOut.mockResolvedValue({});
  });

  it("has no Account link and keeps Sign out in en", async () => {
    const { menu } = await openUserMenu("en");

    await within(menu).findByRole("link", { name: "Billing" });
    expect(within(menu).queryByRole("link", { name: "Account" })).toBeNull();
    expect(menuEntries(menu)).toEqual(["Billing", "Sign out"]);
  });

  it("has no Konto link and keeps Wyloguj in pl", async () => {
    const { menu } = await openUserMenu("pl");

    await within(menu).findByRole("link", { name: "Billing" });
    expect(within(menu).queryByRole("link", { name: "Konto" })).toBeNull();
    expect(menuEntries(menu)).toEqual(["Billing", "Wyloguj"]);
  });

  it("links nowhere to /account from the menu", async () => {
    const { menu } = await openUserMenu("en");

    await within(menu).findByRole("link", { name: "Billing" });
    expect(menu.querySelector('a[href="/account"]')).toBeNull();
  });
});
