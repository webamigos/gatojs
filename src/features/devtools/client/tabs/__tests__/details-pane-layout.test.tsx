import { fireEvent, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DevtoolsEntry } from "@/shared/lib/devtools/kinds";
import {
  entry,
  renderTab,
  resetStore,
  seed,
} from "../../__tests__/tab-test-kit";
import { CommandsTab } from "../commands";
import { DatabaseTab } from "../database";
import { EventsTab } from "../events";
import { PermissionsTab } from "../permissions";
import { commandData } from "./tabs-core-kit";

vi.mock("next/navigation", () => ({ usePathname: () => "/pl/dashboard" }));

const SCROLLER = ".overflow-auto, .overflow-y-auto";

const eventData = (name: string) => ({
  id: "0190a000-0000-7000-8000-000000000001",
  name,
  organizationId: "org-1",
  actorUserId: "user-1",
  serviceMode: false,
  payload: {},
  depth: 0,
  rejected: null,
  subscribers: [],
});

const permissionData = (key: string) => ({
  source: "canAccessModule",
  key,
  userRole: "user",
  orgRole: "member",
  allowed: false,
  reason: "default-roles",
});

type TabCase = {
  name: string;
  component: ComponentType;
  entries: () => DevtoolsEntry[];
};

const TABS: TabCase[] = [
  {
    name: "Database",
    component: DatabaseTab,
    entries: () => [
      entry(1, "query", { sql: "SELECT 1", durationMs: 7, target: null }),
      entry(2, "query", { sql: "SELECT 2", durationMs: 8, target: null }),
      entry(3, "query", { sql: "SELECT 3", durationMs: 9, target: null }),
      entry(4, "tenant-scope", {
        model: "Member",
        operation: "findMany",
        outcome: "refused",
        reason: null,
      }),
    ],
  },
  {
    name: "Commands",
    component: CommandsTab,
    entries: () => [
      entry(1, "command", commandData({ key: "first.one" })),
      entry(2, "command", commandData({ key: "second.two" })),
      entry(3, "command", commandData({ key: "third.three" })),
    ],
  },
  {
    name: "Events",
    component: EventsTab,
    entries: () => [
      entry(1, "event", eventData("users.invited")),
      entry(2, "event", eventData("users.removed")),
      entry(3, "event", eventData("users.updated")),
    ],
  },
  {
    name: "Permissions",
    component: PermissionsTab,
    entries: () => [
      entry(1, "permission", permissionData("uploads.delete-others")),
      entry(2, "permission", permissionData("uploads.manage")),
      entry(3, "permission", permissionData("users.invite")),
    ],
  },
];

const details = () => screen.getByRole("group", { name: "Details" });

const rows = () =>
  screen
    .getAllByRole("button")
    .filter(
      (button) =>
        button.hasAttribute("aria-pressed") && !details().contains(button),
    );

const scrollerOf = (element: HTMLElement): HTMLElement | null =>
  element.closest<HTMLElement>(SCROLLER);

const sharedParent = (first: HTMLElement, second: HTMLElement) => {
  let candidate: HTMLElement | null = first.parentElement;
  while (candidate !== null && !candidate.contains(second)) {
    candidate = candidate.parentElement;
  }
  return candidate;
};

const mount = (tab: TabCase) => {
  seed(...tab.entries());
  const Component = tab.component;
  renderTab(<Component />);
};

describe.each(TABS)("$name tab details pane", (tab) => {
  beforeEach(resetStore);

  it("puts the entry list in a scroll container that does not hold the details", () => {
    mount(tab);

    const listScroller = scrollerOf(rows()[0]!);

    expect(listScroller).not.toBeNull();
    expect(listScroller!.contains(details())).toBe(false);
  });

  it("gives the details their own scroll container that holds no entry row", () => {
    mount(tab);

    const detailsScroller = scrollerOf(details());

    expect(detailsScroller).not.toBeNull();
    expect(rows().some((row) => detailsScroller!.contains(row))).toBe(false);
  });

  it("lays the list and the details out in a grid limited to the available height", () => {
    mount(tab);

    const listScroller = scrollerOf(rows()[0]!);
    const detailsScroller = scrollerOf(details());
    expect(listScroller).not.toBeNull();
    expect(detailsScroller).not.toBeNull();
    const grid = sharedParent(listScroller!, detailsScroller!);

    expect(grid).not.toBeNull();
    expect(grid!.classList.contains("h-full")).toBe(true);
    expect(grid!.classList.contains("min-h-0")).toBe(true);
  });

  it("shows the next selected entry from the top of the details pane", () => {
    mount(tab);
    fireEvent.click(rows()[0]!);
    const before = scrollerOf(details());
    expect(before).not.toBeNull();
    before!.scrollTop = 200;

    fireEvent.click(rows()[1]!);

    expect(scrollerOf(details())!.scrollTop).toBe(0);
  });
});

describe.each(TABS)("$name tab selected row", (tab) => {
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    resetStore();
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  const scrolledElements = () => scrollIntoView.mock.contexts;

  it("does not scroll any row into view on first render when nothing is selected", () => {
    mount(tab);

    expect(
      rows().some((row) => row.getAttribute("aria-pressed") === "true"),
    ).toBe(false);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("scrolls the clicked last row into view with the nearest block alignment", () => {
    mount(tab);
    const last = rows().length - 1;

    fireEvent.click(rows()[last]!);

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrolledElements()).toContain(rows()[last]);
  });

  it("scrolls the newly selected row into view, not the previously selected one", () => {
    mount(tab);
    fireEvent.click(rows()[0]!);
    scrollIntoView.mockClear();

    fireEvent.click(rows()[1]!);

    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(scrolledElements()).toContain(rows()[1]);
    expect(scrolledElements()).not.toContain(rows()[0]);
  });
});
