import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@/i18n/routing",
  async () => (await import("./sidebar-groups-fixture")).routing,
);
vi.mock("@/shared/lib/auth/client", () => ({
  authClient: { signOut: vi.fn() },
}));
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("./sidebar-groups-fixture")).fixtureModules,
}));
vi.mock("@/nav-icons.generated", () => ({
  navIcons: { settings: () => <svg data-icon="settings" /> },
}));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Sidebar Test Project", slug: "sidebar-test-project" },
}));
vi.mock("@/gato.config", async () => ({
  default: (await import("./sidebar-groups-fixture")).gatoConfig,
}));

import { currentPath } from "./sidebar-groups-fixture";
import {
  cookies,
  forgetCookies,
  goTo,
  group,
  menu,
  open,
  rows,
} from "./sidebar-groups-test-kit";

const NARROW = { collapsed: true, openGroups: [] };
const NARROW_WITH_RECORDS = { collapsed: true, openGroups: ["records"] };
const CURRENT_LOOK = "bg-sidebar-primary";

function heading() {
  return screen.queryByRole("heading", { name: "Settings" });
}

function menuClosed() {
  return waitFor(() => {
    expect(heading()).toBeNull();
    expect(screen.queryByRole("link", { name: "Users" })).toBeNull();
  });
}

beforeEach(forgetCookies);
afterEach(forgetCookies);

describe("a group in the narrow sidebar", () => {
  it("is one icon with a name, also when the cookie has it open", () => {
    open("/dashboard", {
      saved: { collapsed: true, openGroups: ["settings"] },
    });

    expect(
      group("Settings").querySelector("[data-icon='settings']"),
    ).not.toBeNull();
    expect(
      within(menu())
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/dashboard", "/reports", "/audit-log/exports"]);
    expect(within(menu()).getAllByRole("button")).toHaveLength(2);
    expect(heading()).toBeNull();
  });

  it("shows its name as a tooltip", () => {
    open("/dashboard", { saved: NARROW });

    expect(group("Settings")).toHaveAttribute("title", "Settings");
  });

  it("opens a small menu with the name of the group and its links", async () => {
    open("/dashboard", { saved: NARROW });

    await userEvent.click(group("Settings"));

    expect(
      await screen.findByRole("heading", { name: "Settings" }),
    ).toBeInTheDocument();
    const auditLog = screen.getByRole("link", { name: "Audit log" });
    const users = screen.getByRole("link", { name: "Users" });
    expect(auditLog).toHaveAttribute("href", "/audit-log");
    expect(users).toHaveAttribute("href", "/users");
    expect(auditLog).toAppearBefore(users);
    expect(screen.queryByRole("link", { name: "Archive" })).toBeNull();
  });

  it("a click on a link opens the page and closes the small menu", async () => {
    open("/dashboard", { saved: NARROW });

    await userEvent.click(group("Settings"));
    await userEvent.click(await screen.findByRole("link", { name: "Users" }));

    expect(currentPath()).toBe("/users");
    await menuClosed();
  });

  it("a click on the link of the current page closes the small menu too", async () => {
    open("/users", { saved: NARROW });

    await userEvent.click(group("Settings"));
    const users = await screen.findByRole("link", { name: "Users" });
    expect(users).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Audit log" })).not.toHaveAttribute(
      "aria-current",
    );
    await userEvent.click(users);

    await menuClosed();
  });

  it("works with the keyboard: Enter opens, Tab reaches the links, Escape closes and returns the focus", async () => {
    const user = userEvent.setup();
    open("/dashboard", { saved: NARROW });
    group("Settings").focus();

    await user.keyboard("{Enter}");
    const users = await screen.findByRole("link", { name: "Users" });
    for (
      let presses = 0;
      presses < 5 && document.activeElement !== users;
      presses++
    ) {
      await user.tab();
    }
    expect(users).toHaveFocus();
    await user.keyboard("{Escape}");

    await menuClosed();
    await waitFor(() => expect(group("Settings")).toHaveFocus());
    expect(currentPath()).toBe("/dashboard");
  });

  it("Escape returns the focus also after the menu was opened with a click", async () => {
    const user = userEvent.setup();
    open("/dashboard", { saved: NARROW });

    await user.click(group("Settings"));
    await screen.findByRole("link", { name: "Users" });
    await user.keyboard("{Escape}");

    await menuClosed();
    await waitFor(() => expect(group("Settings")).toHaveFocus());
  });

  it("opening and closing the small menu does not change the opened groups", async () => {
    const user = userEvent.setup();
    const written = vi.spyOn(document, "cookie", "set");
    open("/dashboard", { saved: NARROW_WITH_RECORDS });

    await user.click(group("Settings"));
    await screen.findByRole("link", { name: "Users" });
    await user.keyboard("{Escape}");
    await menuClosed();
    expect(written).not.toHaveBeenCalled();
    written.mockRestore();
    await user.click(screen.getByRole("button", { name: "Expand menu" }));

    expect(rows()).toEqual([
      "Dashboard",
      "Reports",
      "Records",
      "Archive",
      "Roles",
      "Settings",
      "Exports",
    ]);
    expect(cookies()).toEqual([
      "sidebar=%7B%22collapsed%22%3Afalse%2C%22openGroups%22%3A%5B%22records%22%5D%7D",
    ]);
  });

  it("is marked when the current page is in it", () => {
    open("/users", { saved: NARROW });

    expect(group("Settings")).toHaveClass(CURRENT_LOOK);
    expect(group("Records")).not.toHaveClass(CURRENT_LOOK);
    goTo("/dashboard");

    expect(group("Settings")).not.toHaveClass(CURRENT_LOOK);
    expect(within(menu()).getByRole("link", { name: "Dashboard" })).toHaveClass(
      CURRENT_LOOK,
    );
  });

  it("is not marked when a longer address is in another group", () => {
    open("/users/roles", { saved: NARROW });

    expect(group("Records")).toHaveClass(CURRENT_LOOK);
    expect(group("Settings")).not.toHaveClass(CURRENT_LOOK);
  });

  it("has aria-current only when the current page is in it", () => {
    open("/users", { saved: NARROW });

    expect(group("Settings")).toHaveAttribute("aria-current", "true");
    expect(group("Records")).not.toHaveAttribute("aria-current");
  });
});
