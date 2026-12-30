import { screen, within } from "@testing-library/react";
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
  CLOSED_COOKIE,
  controlledList,
  cookies,
  forgetCookies,
  group,
  NARROW_SETTINGS_COOKIE,
  open,
  rows,
  SETTINGS_COOKIE,
} from "./sidebar-groups-test-kit";

const CLOSED_ROWS = ["Dashboard", "Reports", "Records", "Settings", "Exports"];
const SETTINGS_OPEN_ROWS = [
  "Dashboard",
  "Reports",
  "Records",
  "Settings",
  "Audit log",
  "Users",
  "Exports",
];

async function openDrawer(): Promise<HTMLElement> {
  await userEvent.click(screen.getByRole("button", { name: "Open menu" }));
  return drawer();
}

function drawer(): HTMLElement {
  const menus = screen.getAllByRole("navigation");
  expect(menus).toHaveLength(2);
  return menus[1];
}

async function closeDrawer() {
  await userEvent.click(screen.getByRole("button", { name: "Close menu" }));
  expect(screen.getAllByRole("navigation")).toHaveLength(1);
}

beforeEach(forgetCookies);
afterEach(forgetCookies);

describe("the groups in the drawer", () => {
  it("open and close in place and leave the drawer open", async () => {
    open("/dashboard");
    const menu = await openDrawer();
    expect(rows(menu)).toEqual(CLOSED_ROWS);

    await userEvent.click(group("Settings", menu));
    expect(rows(drawer())).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([SETTINGS_COOKIE]);
    await userEvent.click(group("Settings", drawer()));

    expect(rows(drawer())).toEqual(CLOSED_ROWS);
    expect(cookies()).toEqual([CLOSED_COOKIE]);
  });

  it("a click on a link of a group opens the page and closes the drawer", async () => {
    open("/dashboard");
    const menu = await openDrawer();

    await userEvent.click(group("Settings", menu));
    await userEvent.click(
      within(drawer()).getByRole("link", { name: "Users" }),
    );

    expect(currentPath()).toBe("/users");
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
  });

  it("name a list of the drawer, not the one of the wide sidebar", async () => {
    open("/dashboard", {
      saved: { collapsed: false, openGroups: ["settings"] },
    });
    const menu = await openDrawer();

    expect(menu).toContainElement(controlledList(group("Settings", menu)));
    const ids = Array.from(document.querySelectorAll("[id]")).map(
      ({ id }) => id,
    );
    expect(ids).toEqual([...new Set(ids)]);
  });

  it("of a narrow sidebar have labels, and opening one keeps the sidebar narrow", async () => {
    open("/dashboard", { saved: { collapsed: true, openGroups: [] } });
    const menu = await openDrawer();
    expect(rows(menu)).toEqual(CLOSED_ROWS);

    await userEvent.click(group("Settings", menu));
    expect(rows(drawer())).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([NARROW_SETTINGS_COOKIE]);
    await closeDrawer();

    expect(
      screen.getByRole("button", { name: "Expand menu" }),
    ).toBeInTheDocument();
  });

  it("the group of the current page is open and stays open when the drawer opens on another page", async () => {
    open("/users");
    expect(rows(await openDrawer())).toEqual(SETTINGS_OPEN_ROWS);

    await userEvent.click(
      within(drawer()).getByRole("link", { name: "Dashboard" }),
    );
    expect(currentPath()).toBe("/dashboard");

    expect(rows(await openDrawer())).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([]);
  });

  it("the group of the current page that the person closed is closed when the drawer opens again", async () => {
    open("/users");
    const menu = await openDrawer();

    await userEvent.click(group("Settings", menu));
    await closeDrawer();

    expect(rows(await openDrawer())).toEqual(CLOSED_ROWS);
  });
});
