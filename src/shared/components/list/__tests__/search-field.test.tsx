import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import enMessages from "@/app/messages/en.json";
import plMessages from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";

const { stableRouter, currentSearch } = vi.hoisted(() => ({
  stableRouter: { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() },
  currentSearch: { value: "" },
}));

vi.mock("@/i18n/routing", () => ({ useRouter: () => stableRouter }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(currentSearch.value),
}));

import { useListUrlParams } from "@/shared/hooks/use-list-url-params";
import { SearchField } from "../search-field";

const LABEL = "Search by name or email";

function PeopleSearch({ value }: { value: string | undefined }) {
  const { update } = useListUrlParams("/users");
  return <SearchField label={LABEL} value={value} update={update} />;
}

function tree(value: string | undefined, locale: "en" | "pl" = "en") {
  return (
    <TestIntlProvider
      locale={locale}
      messages={locale === "en" ? enMessages : plMessages}
    >
      <PeopleSearch value={value} />
    </TestIntlProvider>
  );
}

function field(): HTMLElement {
  return screen.getByLabelText(LABEL);
}

function pushedParams(): Record<string, string>[] {
  return stableRouter.push.mock.calls.map(([href]) => {
    const url = new URL(String(href), "http://test");
    expect(url.pathname).toBe("/users");
    return Object.fromEntries(url.searchParams);
  });
}

beforeEach(() => {
  currentSearch.value = "";
});

describe("SearchField", () => {
  it.each([
    ["en", "Search..."],
    ["pl", "Szukaj..."],
  ] as const)("has the shared placeholder in %s: %s", (locale, placeholder) => {
    render(tree(undefined, locale));

    expect(field()).toHaveValue("");
    expect(field()).toHaveAttribute("placeholder", placeholder);
  });

  it("shows the search from the address", () => {
    render(tree("jan"));

    expect(field()).toHaveValue("jan");
  });

  it("does not change the address while typing", async () => {
    const user = userEvent.setup();
    render(tree(undefined));

    await user.type(field(), "jan");

    expect(field()).toHaveValue("jan");
    expect(stableRouter.push).not.toHaveBeenCalled();
  });

  it("accepts at most 200 characters, the longest search the list reads", () => {
    render(tree(undefined));

    expect(field()).toHaveAttribute("maxlength", "200");
  });

  it.each([
    [
      "pasted",
      (user: ReturnType<typeof userEvent.setup>, text: string) =>
        user.paste(text),
    ],
    [
      "typed",
      (user: ReturnType<typeof userEvent.setup>, text: string) =>
        user.keyboard(text),
    ],
  ])("201 characters %s search for the first 200", async (_label, enter) => {
    const user = userEvent.setup();
    render(tree(undefined));

    await user.click(field());
    await enter(user, `${"a".repeat(200)}b`);
    expect(field()).toHaveValue("a".repeat(200));
    await user.keyboard("{Enter}");

    expect(pushedParams()).toEqual([{ search: "a".repeat(200) }]);
  });

  it("does not send the form to the server", () => {
    render(tree(undefined));

    const isSentByTheBrowser = fireEvent.submit(screen.getByRole("search"));

    expect(isSentByTheBrowser).toBe(false);
  });

  it("searches once on Enter, also when the field then loses focus", async () => {
    const user = userEvent.setup();
    currentSearch.value = "status=suspended&pageSize=25&page=3";
    render(tree(undefined));

    await user.type(field(), "jan{Enter}");
    expect(pushedParams()).toEqual([
      { status: "suspended", pageSize: "25", search: "jan" },
    ]);

    await user.tab();
    expect(field()).not.toHaveFocus();
    expect(stableRouter.push).toHaveBeenCalledTimes(1);
  });

  it("does not search again on blur after the new address has arrived", async () => {
    const user = userEvent.setup();
    const { rerender } = render(tree(undefined));

    await user.type(field(), "jan{Enter}");
    currentSearch.value = "search=jan";
    rerender(tree("jan"));
    await user.tab();

    expect(field()).toHaveValue("jan");
    expect(stableRouter.push).toHaveBeenCalledTimes(1);
  });

  it("searches once when the field loses focus without Enter", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=ann&page=2";
    render(tree("ann"));

    await user.clear(field());
    await user.type(field(), "jan");
    await user.tab();

    expect(pushedParams()).toEqual([{}, { search: "jan" }]);
  });

  it.each([["{Enter}"], [" {Enter}"], [""], [" "]])(
    "typing %j after an unchanged search and leaving does not change the address",
    async (typed) => {
      const user = userEvent.setup();
      currentSearch.value = "search=jan&page=2";
      render(tree("jan"));

      await user.click(field());
      if (typed !== "") {
        await user.keyboard(typed);
      }
      await user.tab();

      expect(field()).not.toHaveFocus();
      expect(stableRouter.push).not.toHaveBeenCalled();
    },
  );

  it("does not change the address for spaces without a search", async () => {
    const user = userEvent.setup();
    render(tree(undefined));

    await user.type(field(), "   {Enter}");
    await user.tab();

    expect(stableRouter.push).not.toHaveBeenCalled();
  });

  it("puts the trimmed text in the address", async () => {
    const user = userEvent.setup();
    render(tree(undefined));

    await user.type(field(), "  jan kowalski {Enter}");

    expect(pushedParams()).toEqual([{ search: "jan kowalski" }]);
  });

  it.each([["{Enter}"], ["   {Enter}"]])(
    "an emptied field with %j removes the search and the page",
    async (typed) => {
      const user = userEvent.setup();
      currentSearch.value = "search=jan&status=suspended&page=2";
      render(tree("jan"));

      await user.clear(field());
      await user.type(field(), typed);

      expect(pushedParams()).toEqual([{ status: "suspended" }]);
    },
  );

  it.each([
    [
      "with the x of the browser",
      async () => {
        fireEvent.change(field(), { target: { value: "" } });
      },
    ],
    [
      "letter by letter",
      (user: ReturnType<typeof userEvent.setup>) =>
        user.type(field(), "{Backspace}{Backspace}{Backspace}"),
    ],
  ])(
    "emptied %s removes the search and the page at once, and only once",
    async (_label, empty) => {
      const user = userEvent.setup();
      currentSearch.value = "search=jan&status=suspended&page=2";
      render(tree("jan"));

      await empty(user);
      expect(field()).toHaveValue("");
      expect(pushedParams()).toEqual([{ status: "suspended" }]);

      await user.type(field(), "{Enter}");
      await user.tab();
      expect(stableRouter.push).toHaveBeenCalledTimes(1);
    },
  );

  it("emptied before anything was searched does not change the address", async () => {
    const user = userEvent.setup();
    currentSearch.value = "status=suspended&page=2";
    render(tree(undefined));

    await user.type(field(), "ja{Backspace}{Backspace}");
    await user.tab();

    expect(field()).toHaveValue("");
    expect(stableRouter.push).not.toHaveBeenCalled();
  });

  it("a shorter text and a space instead of the search still wait for Enter", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=jan";
    render(tree("jan"));

    await user.type(field(), "{Backspace}");
    expect(field()).toHaveValue("ja");
    expect(stableRouter.push).not.toHaveBeenCalled();
    fireEvent.change(field(), { target: { value: " " } });
    expect(stableRouter.push).not.toHaveBeenCalled();

    await user.type(field(), "{Enter}");
    expect(pushedParams()).toEqual([{}]);
  });

  it("text typed after emptying stays when the full list arrives, and Enter searches for it", async () => {
    const user = userEvent.setup();
    currentSearch.value = "search=jan";
    const { rerender } = render(tree("jan"));

    await user.clear(field());
    await user.type(field(), "ann");
    currentSearch.value = "";
    rerender(tree(undefined));

    expect(field()).toHaveValue("ann");
    await user.keyboard("{Enter}");
    expect(pushedParams()).toEqual([{}, { search: "ann" }]);
  });

  it("searches for the word all like for any other text", async () => {
    const user = userEvent.setup();
    render(tree(undefined));

    await user.type(field(), "all{Enter}");

    expect(pushedParams()).toEqual([{ search: "all" }]);
  });

  it("takes a new search from the address when it has no focus", () => {
    const { rerender } = render(tree("jan"));

    rerender(tree("ann"));
    expect(field()).toHaveValue("ann");

    rerender(tree(undefined));
    expect(field()).toHaveValue("");
  });

  it("keeps the text being typed when a new address arrives", async () => {
    const user = userEvent.setup();
    const { rerender } = render(tree(undefined));

    await user.type(field(), "jan{Enter}");
    await user.type(field(), " kow");
    currentSearch.value = "search=jan";
    rerender(tree("jan"));

    expect(field()).toHaveValue("jan kow");
    await user.keyboard("{Enter}");
    expect(pushedParams()).toEqual([{ search: "jan" }, { search: "jan kow" }]);
  });

  it("searches for the same text again after it was cleared elsewhere", async () => {
    const user = userEvent.setup();
    const { rerender } = render(tree(undefined));

    await user.type(field(), "jan{Enter}");
    await user.tab();
    rerender(tree("jan"));
    rerender(tree(undefined));
    expect(field()).toHaveValue("");
    await user.type(field(), "jan{Enter}");

    expect(pushedParams()).toEqual([{ search: "jan" }, { search: "jan" }]);
  });

  it("takes back a search that was emptied before its page arrived", async () => {
    const user = userEvent.setup();
    render(tree(undefined));

    await user.type(field(), "jan{Enter}");
    await user.clear(field());
    await user.tab();

    expect(pushedParams()).toEqual([{ search: "jan" }, {}]);
  });
});
