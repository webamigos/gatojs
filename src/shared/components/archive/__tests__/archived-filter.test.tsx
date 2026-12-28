import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { router, current } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  current: { params: new URLSearchParams() },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => router }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => current.params,
}));

import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { slowPages } from "@/test/slow-pages";
import { ArchivedFilter } from "../archived-filter";
import { button, inApp, type Locale } from "./archive-buttons-fixture";

interface Page {
  archived: boolean;
}

function Toolbar({ archived }: Page) {
  const { setFilter } = useListUrlParams("/requests");
  return <ArchivedFilter archived={archived} setFilter={setFilter} />;
}

function openList(query: string, page: Page, locale: Locale = "en") {
  current.params = new URLSearchParams(query);
  render(inApp(<Toolbar {...page} />, { locale }));
  return userEvent.setup();
}

function pressed(): [string | null, string | null][] {
  return screen
    .getAllByRole("button")
    .map((element) => [
      element.textContent,
      element.getAttribute("aria-pressed"),
    ]);
}

beforeEach(() => {
  current.params = new URLSearchParams();
});

describe("the filter of archived records", () => {
  it.each([
    ["en", false, "Active", "true", "Archived", "false"],
    ["en", true, "Active", "false", "Archived", "true"],
    ["pl", false, "Aktywne", "true", "Archiwum", "false"],
    ["pl", true, "Aktywne", "false", "Archiwum", "true"],
  ] as const)(
    "in %s with archived=%s marks the view that is shown",
    (locale, archived, active, activeOn, archive, archiveOn) => {
      openList("", { archived }, locale);

      expect(pressed()).toEqual([
        [active, activeOn],
        [archive, archiveOn],
      ]);
      expect(router.push).not.toHaveBeenCalled();
    },
  );

  it("opens the archive on its first page and keeps the search", async () => {
    const user = openList("search=desk&page=3&sortBy=title", {
      archived: false,
    });

    await user.click(button("Archived"));

    expect(router.push.mock.calls).toEqual([
      ["/requests?search=desk&sortBy=title&archived=true"],
    ]);
  });

  it("goes back to the first page of active records and keeps the search", async () => {
    const user = openList("archived=true&search=desk&page=2", {
      archived: true,
    });

    await user.click(button("Active"));

    expect(router.push.mock.calls).toEqual([["/requests?search=desk"]]);
  });

  it("leaves no parameter when there was no other", async () => {
    const user = openList("archived=true", { archived: true });

    await user.click(button("Active"));

    expect(router.push.mock.calls).toEqual([["/requests"]]);
  });

  it("marks the chosen view before the list has arrived", async () => {
    const { Pages, arrive } = slowPages<Page>(router);
    render(
      inApp(
        <Pages first={{ archived: false }}>
          {(page) => <Toolbar {...page} />}
        </Pages>,
      ),
    );
    const user = userEvent.setup();

    await act(() => user.click(button("Archived")));

    const archiveIsMarked = [
      ["Active", "false"],
      ["Archived", "true"],
    ];
    await waitFor(() => expect(pressed()).toEqual(archiveIsMarked));
    expect(button("Archived")).toHaveFocus();

    await arrive({ archived: true });

    expect(pressed()).toEqual(archiveIsMarked);
    expect(button("Archived")).toHaveFocus();
  });

  it("follows the list from active to archived records and back", () => {
    const page = (archived: boolean) => inApp(<Toolbar archived={archived} />);
    const { rerender } = render(page(false));

    rerender(page(true));

    expect(pressed()).toEqual([
      ["Active", "false"],
      ["Archived", "true"],
    ]);

    rerender(page(false));

    expect(pressed()).toEqual([
      ["Active", "true"],
      ["Archived", "false"],
    ]);
  });

  it.each(["Active", "Archived"])(
    "%s is 44 px high on a phone and 28 px on a wider screen",
    (name) => {
      openList("", { archived: false });

      expect(button(name)).toHaveClass("h-7", "max-sm:h-11");
      expect(button(name)).not.toHaveClass("h-8");
    },
  );
});
