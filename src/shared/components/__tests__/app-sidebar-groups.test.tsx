import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { act, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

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

import { ADMIN, MEMBER, navGroups, setPath } from "./sidebar-groups-fixture";
import {
  CLOSED_COOKIE,
  controlledList,
  cookies,
  forgetCookies,
  goTo,
  group,
  menu,
  NARROW_COOKIE,
  NARROW_SETTINGS_COOKIE,
  open,
  page,
  RECORDS_COOKIE,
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
const SETTINGS_OPEN = { collapsed: false, openGroups: ["settings"] };

async function tabThroughMenu(user: UserEvent): Promise<(string | null)[]> {
  const visited: (string | null)[] = [];
  await user.tab();
  while (document.activeElement !== document.body && visited.length < 30) {
    const focused = document.activeElement as HTMLElement;
    if (menu().contains(focused)) {
      visited.push(focused.textContent);
    }
    await user.tab();
  }
  return visited;
}

function currentLinks() {
  return within(menu())
    .queryAllByRole("link", { current: "page" })
    .map((link) => link.textContent);
}

beforeEach(forgetCookies);
afterEach(forgetCookies);

describe("the groups at the first visit", () => {
  it("are closed buttons between the entries, in the order of the menu", () => {
    open("/dashboard");

    expect(rows()).toEqual(CLOSED_ROWS);
    expect(group("Settings")).toHaveAttribute("aria-expanded", "false");
    expect(group("Records")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: "Users" })).toBeNull();
  });

  it("have their icon", () => {
    open("/dashboard");

    expect(
      group("Settings").querySelector("[data-icon='settings']"),
    ).not.toBeNull();
  });

  it("a closed group has no links in the tab order", async () => {
    open("/dashboard");

    expect(await tabThroughMenu(userEvent.setup())).toEqual(CLOSED_ROWS);
  });

  it("a person who sees one page of a group gets the group with this page", async () => {
    open("/dashboard", { accessContext: ADMIN });

    await userEvent.click(group("Settings"));

    expect(rows()).toEqual([
      "Dashboard",
      "Reports",
      "Records",
      "Settings",
      "Audit log",
      "Exports",
    ]);
  });

  it("a person who sees no page of a group does not get the group", () => {
    open("/dashboard", { accessContext: MEMBER });

    expect(rows()).toEqual(["Dashboard", "Reports", "Records", "Exports"]);
  });
});

describe("a group that the person opens", () => {
  it("shows its links in the list that aria-controls names, and the cookie remembers it", async () => {
    open("/dashboard");

    await userEvent.click(group("Settings"));

    expect(group("Settings")).toHaveAttribute("aria-expanded", "true");
    expect(group("Records")).toHaveAttribute("aria-expanded", "false");
    const list = controlledList(group("Settings"));
    expect(list).toHaveRole("list");
    expect(
      within(list)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["Audit log", "/audit-log"],
      ["Users", "/users"],
    ]);
    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([SETTINGS_COOKIE]);
  });

  it("closes after the second click, and the cookie forgets it", async () => {
    open("/dashboard");

    await userEvent.click(group("Settings"));
    await userEvent.click(group("Settings"));

    expect(group("Settings")).toHaveAttribute("aria-expanded", "false");
    expect(rows()).toEqual(CLOSED_ROWS);
    expect(cookies()).toEqual([CLOSED_COOKIE]);
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("opens and closes with %s and keeps the focus", async (_name, key) => {
    const user = userEvent.setup();
    open("/dashboard");
    group("Settings").focus();

    await user.keyboard(key);
    expect(group("Settings")).toHaveAttribute("aria-expanded", "true");
    expect(cookies()).toEqual([SETTINGS_COOKIE]);
    expect(group("Settings")).toHaveFocus();
    await user.keyboard(key);
    expect(group("Settings")).toHaveAttribute("aria-expanded", "false");
    expect(cookies()).toEqual([CLOSED_COOKIE]);
    expect(group("Settings")).toHaveFocus();
  });

  it("has its links in the tab order right after the button", async () => {
    open("/dashboard", { saved: SETTINGS_OPEN });

    expect(await tabThroughMenu(userEvent.setup())).toEqual(SETTINGS_OPEN_ROWS);
  });

  it("writes the cookie once, for a year and for every path", async () => {
    const written = vi.spyOn(document, "cookie", "set");
    onTestFinished(() => written.mockRestore());
    open("/dashboard");

    await userEvent.click(group("Settings"));

    expect(written.mock.calls).toEqual([
      [`${SETTINGS_COOKIE}; Path=/; Max-Age=31536000; SameSite=Lax`],
    ]);
  });

  it("does not close another group", async () => {
    open("/dashboard", { saved: SETTINGS_OPEN });

    await userEvent.click(group("Records"));
    expect(group("Records")).toHaveAttribute("aria-expanded", "true");
    expect(group("Settings")).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(group("Settings"));

    expect(group("Records")).toHaveAttribute("aria-expanded", "true");
    expect(group("Settings")).toHaveAttribute("aria-expanded", "false");
    expect(cookies()).toEqual([RECORDS_COOKIE]);
  });

  it("leaves a group opened by an earlier page open when the person closes the group of the current page", async () => {
    open("/users");
    goTo("/reports/archive");

    await userEvent.click(group("Records"));

    expect(group("Records")).toHaveAttribute("aria-expanded", "false");
    expect(group("Settings")).toHaveAttribute("aria-expanded", "true");
  });

  it("stays open and remembered when the width changes", async () => {
    open("/dashboard");

    await userEvent.click(group("Settings"));
    await userEvent.click(
      screen.getByRole("button", { name: "Collapse menu" }),
    );
    expect(cookies()).toEqual([NARROW_SETTINGS_COOKIE]);
    await userEvent.click(screen.getByRole("button", { name: "Expand menu" }));

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([SETTINGS_COOKIE]);
  });

  it("of the cookie is open after a load", () => {
    open("/dashboard", { saved: SETTINGS_OPEN });

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([]);
  });

  it("that the menu does not have is ignored", () => {
    open("/dashboard", { saved: { collapsed: false, openGroups: ["gone"] } });

    expect(rows()).toEqual(CLOSED_ROWS);
    expect(cookies()).toEqual([]);
  });

  it("that the menu does not have leaves the cookie when the person opens another group", async () => {
    open("/dashboard", { saved: { collapsed: false, openGroups: ["gone"] } });

    await userEvent.click(group("Settings"));

    expect(cookies()).toEqual([SETTINGS_COOKIE]);
  });

  it("that the menu does not have leaves the cookie when the width changes", async () => {
    open("/dashboard", {
      saved: { collapsed: false, openGroups: ["gone", "settings"] },
    });

    await userEvent.click(
      screen.getByRole("button", { name: "Collapse menu" }),
    );

    expect(cookies()).toEqual([NARROW_SETTINGS_COOKIE]);
  });

  it("named like a property of every object leaves the cookie when the width changes", async () => {
    open("/dashboard", {
      saved: { collapsed: false, openGroups: ["constructor"] },
    });

    await userEvent.click(
      screen.getByRole("button", { name: "Collapse menu" }),
    );

    expect(cookies()).toEqual([
      "sidebar=%7B%22collapsed%22%3Atrue%2C%22openGroups%22%3A%5B%5D%7D",
    ]);
  });
});

describe("the group of the current page", () => {
  it("is open, and only the link has aria-current", () => {
    open("/users");

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(group("Settings")).toHaveAttribute("aria-expanded", "true");
    expect(currentLinks()).toEqual(["Users"]);
  });

  it("is open on a page below the entry", () => {
    open("/users/42");

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(currentLinks()).toEqual(["Users"]);
  });

  it("stays open after a move to another page, and is closed after a load there", () => {
    const { unmount } = open("/users");

    goTo("/dashboard");
    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(currentLinks()).toEqual(["Dashboard"]);
    unmount();
    open("/dashboard");

    expect(rows()).toEqual(CLOSED_ROWS);
  });

  it("opens when the person moves to a page in it", () => {
    open("/dashboard");

    goTo("/users");

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(currentLinks()).toEqual(["Users"]);
  });

  it("writes no cookie on a load or on a move between pages", () => {
    const written = vi.spyOn(document, "cookie", "set");
    onTestFinished(() => written.mockRestore());

    open("/users");
    goTo("/dashboard");
    goTo("/reports/archive");
    goTo("/audit-log");

    expect(written).not.toHaveBeenCalled();
  });

  it("is not remembered when the person opens another group", async () => {
    open("/users");

    await userEvent.click(group("Records"));

    expect(group("Settings")).toHaveAttribute("aria-expanded", "true");
    expect(cookies()).toEqual([RECORDS_COOKIE]);
  });

  it("is not remembered when the width changes", async () => {
    open("/users");

    await userEvent.click(
      screen.getByRole("button", { name: "Collapse menu" }),
    );
    expect(cookies()).toEqual([NARROW_COOKIE]);
    await userEvent.click(screen.getByRole("button", { name: "Expand menu" }));

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([CLOSED_COOKIE]);
  });

  it("closes, stays closed on a page of the same entry and opens on another entry of the group", async () => {
    open("/users");

    await userEvent.click(group("Settings"));
    expect(rows()).toEqual(CLOSED_ROWS);
    expect(cookies()).toEqual([CLOSED_COOKIE]);
    goTo("/users/1");
    expect(rows()).toEqual(CLOSED_ROWS);
    goTo("/audit-log");

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(currentLinks()).toEqual(["Audit log"]);
    expect(cookies()).toEqual([CLOSED_COOKIE]);
  });

  it("that the person closed stays closed on a page outside the group", async () => {
    open("/users");

    await userEvent.click(group("Settings"));
    goTo("/dashboard");

    expect(rows()).toEqual(CLOSED_ROWS);
  });

  it("that the person closed is open again after leaving the group and coming back", async () => {
    open("/users");

    await userEvent.click(group("Settings"));
    goTo("/dashboard");
    goTo("/users");

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
  });

  it("that the cookie remembers is forgotten when the person closes it", async () => {
    open("/users", {
      saved: { collapsed: false, openGroups: ["records", "settings"] },
    });

    await userEvent.click(group("Settings"));

    expect(group("Settings")).toHaveAttribute("aria-expanded", "false");
    expect(cookies()).toEqual([RECORDS_COOKIE]);
    goTo("/dashboard");
    expect(group("Settings")).toHaveAttribute("aria-expanded", "false");
    expect(group("Records")).toHaveAttribute("aria-expanded", "true");
  });

  it("is remembered when the person closes it and opens it again", async () => {
    open("/users");

    await userEvent.click(group("Settings"));
    await userEvent.click(group("Settings"));

    expect(rows()).toEqual(SETTINGS_OPEN_ROWS);
    expect(cookies()).toEqual([SETTINGS_COOKIE]);
  });

  it("that stayed open on another page closes after one click", async () => {
    open("/users");
    goTo("/dashboard");

    await userEvent.click(group("Settings"));

    expect(rows()).toEqual(CLOSED_ROWS);
    expect(cookies()).toEqual([CLOSED_COOKIE]);
  });
});

describe("the longest address across groups", () => {
  function openGroups() {
    return within(menu())
      .getAllByRole("button", { expanded: true })
      .map((button) => button.textContent);
  }

  it("a longer address in another group wins", () => {
    open("/users/roles");

    expect(currentLinks()).toEqual(["Roles"]);
    expect(openGroups()).toEqual(["Records"]);
  });

  it("an entry outside the groups that is a prefix does not take the page of a group", () => {
    open("/reports/archive/7");

    expect(currentLinks()).toEqual(["Archive"]);
    expect(openGroups()).toEqual(["Records"]);
  });

  it("a longer address outside the groups leaves the group closed", () => {
    open("/audit-log/exports");

    expect(rows()).toEqual(CLOSED_ROWS);
    expect(currentLinks()).toEqual(["Exports"]);
  });
});

describe("the name of a group", () => {
  it("is in the language of the page", () => {
    open("/dashboard", { locale: "pl" });

    expect(rows()).toEqual([
      "Pulpit",
      "Raporty",
      "Kartoteki",
      "Ustawienia",
      "Eksporty",
    ]);
  });

  it("is in the default language when the language of the page has no text", () => {
    open("/dashboard", { locale: "de" });

    expect(group("Ustawienia")).toHaveAttribute("aria-expanded", "false");
  });

  it("is the id of the group when no language has a text", () => {
    const { label } = navGroups.settings;
    navGroups.settings.label = {};
    onTestFinished(() => {
      navGroups.settings.label = label;
    });

    open("/dashboard");

    expect(group("settings")).toHaveAttribute("aria-expanded", "false");
  });
});

describe("the HTML from the server in the browser", () => {
  it.each([
    ["the group of the current page", "/users", undefined, SETTINGS_OPEN_ROWS],
    ["a remembered group", "/dashboard", SETTINGS_OPEN, SETTINGS_OPEN_ROWS],
    ["closed groups", "/dashboard", undefined, CLOSED_ROWS],
    [
      "a narrow sidebar",
      "/users",
      { collapsed: true, openGroups: ["settings"] },
      ["", "", "", "", ""],
    ],
  ])("with %s has no mismatch", async (_name, path, saved, expected) => {
    setPath(path);
    const container = document.createElement("div");
    document.body.append(container);
    onTestFinished(() => container.remove());
    container.innerHTML = renderToString(page({ saved }));
    expect(rows(within(container).getByRole("navigation"))).toEqual(expected);

    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, page({ saved }), { onRecoverableError }),
    );

    expect(rows(within(container).getByRole("navigation"))).toEqual(expected);
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(cookies()).toEqual([]);
    await act(async () => root.unmount());
  });
});
