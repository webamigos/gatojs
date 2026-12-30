import { useState } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import {
  pendingServer,
  type PendingRequest,
} from "@/shared/lib/options/__tests__/pending-server.fixture";
import type { OptionPage } from "@/shared/lib/options/option-page";
import {
  SearchableSelect,
  type SelectFromServerProps,
} from "../searchable-select";

type Locale = "en" | "pl";
type User = ReturnType<typeof userEvent.setup>;

const ANN = { value: "1", label: "Ann" };
const ADA = { value: "2", label: "Ada" };

function PersonField({
  value: initial,
  onChange,
  ...props
}: Partial<SelectFromServerProps> & Pick<SelectFromServerProps, "search">) {
  const [value, setValue] = useState<string | null>(initial ?? null);
  return (
    <>
      <label htmlFor="person">Person</label>
      <SearchableSelect
        id="person"
        name="person"
        {...props}
        value={value}
        onChange={(next) => {
          onChange?.(next);
          setValue(next);
        }}
      />
    </>
  );
}

function renderField(
  props: Partial<SelectFromServerProps> = {},
  locale: Locale = "en",
) {
  const server = pendingServer();
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  const tree = (search: SelectFromServerProps["search"]) => (
    <TestIntlProvider
      locale={locale}
      messages={locale === "en" ? coreEn : corePl}
    >
      <form
        aria-label="Task"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <PersonField {...props} search={search} onChange={onChange} />
        <button type="submit">Send</button>
      </form>
    </TestIntlProvider>
  );
  const { rerender, unmount } = render(tree(server.search));
  return {
    user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }),
    server,
    onChange,
    onSubmit,
    unmount,
    pageSearchesWith: (search: SelectFromServerProps["search"]) =>
      rerender(tree(search)),
  };
}

function renderFieldOfPage() {
  const server = pendingServer();
  const onChange = vi.fn();
  const tree = (
    page: Pick<SelectFromServerProps, "value" | "selected"> = { value: null },
  ) => (
    <TestIntlProvider locale="en" messages={coreEn}>
      <SearchableSelect
        aria-label="Person"
        {...page}
        search={server.search}
        onChange={onChange}
      />
    </TestIntlProvider>
  );
  const { rerender } = render(tree());
  return {
    user: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }),
    server,
    onChange,
    pageSets: (page: Parameters<typeof tree>[0]) => rerender(tree(page)),
  };
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("combobox", { name: "Person" });
}

function submittedPerson(): FormDataEntryValue[] {
  return new FormData(
    screen.getByRole<HTMLFormElement>("form", { name: "Task" }),
  ).getAll("person");
}

function optionNames(): (string | null)[] {
  return screen.queryAllByRole("option").map((option) => option.textContent);
}

function announcedTexts(): string[] {
  return screen
    .queryAllByRole("status")
    .map((status) => status.textContent ?? "")
    .filter((text) => text !== "");
}

async function pass(milliseconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
}

async function answer(request: PendingRequest, page: OptionPage) {
  await act(async () => {
    request.answer(page);
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function fail(request: PendingRequest) {
  await act(async () => {
    request.fail();
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function typeOver(user: User, text: string) {
  await user.type(field(), text, {
    initialSelectionStart: 0,
    initialSelectionEnd: field().value.length,
  });
}

function expectListOpen() {
  expect(field()).toHaveAttribute("aria-expanded", "true");
}

function expectListClosed() {
  expect(field()).toHaveAttribute("aria-expanded", "false");
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  vi.useFakeTimers();
  // WHY: Testing Library advances fake timers only when it finds a global named jest.
  vi.stubGlobal("jest", {
    advanceTimersByTime: (milliseconds: number) =>
      vi.advanceTimersByTime(milliseconds),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("SearchableSelect with search: opening the list", () => {
  it.each([
    ["en", "Searching…"],
    ["pl", "Szukam…"],
  ] as const)(
    "asks the server only after a click and says in %s: %s, until the options come",
    async (locale, searching) => {
      const { user, server } = renderField({}, locale);
      await pass(1_000);
      expect(server.queries()).toEqual([]);

      await user.click(field());

      expect(server.queries()).toEqual([""]);
      expect(
        (await screen.findByText(searching)).closest('[role="status"]'),
      ).toBeInTheDocument();
      expect(announcedTexts()).toEqual([searching]);
      expect(optionNames()).toEqual([]);

      await answer(server.request(0), { options: [ADA, ANN], hasMore: false });

      expect(optionNames()).toEqual(["Ada", "Ann"]);
      expect(announcedTexts()).toEqual([]);
      expect(server.queries()).toEqual([""]);
    },
  );

  it("shows the chosen person in the field and marks the option, without searching for the name", async () => {
    const { user, server } = renderField({ value: "1", selected: ANN });

    await user.click(field());
    expect(server.queries()).toEqual([""]);
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });

    expect(field()).toHaveValue("Ann");
    expect(screen.getByRole("option", { name: "Ann" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("option", { name: "Ada" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("the first letter in a closed field is searched at once, the next letters together after 250 ms", async () => {
    const { user, server } = renderField();
    await user.tab();
    expect(field()).toHaveFocus();

    await user.keyboard("a");
    expectListOpen();
    expect(server.queries()).toEqual(["a"]);

    await user.keyboard("nn");
    await pass(249);
    expect(server.queries()).toEqual(["a"]);
    await pass(1);
    expect(server.queries()).toEqual(["a", "ann"]);

    await pass(1_000);
    expect(server.queries()).toEqual(["a", "ann"]);
  });
});

describe("SearchableSelect with search: the answer", () => {
  it("shows what the server found, also when the name does not contain the text", async () => {
    const { user, server } = renderField();
    await user.click(field());
    await user.keyboard("xyz");
    await pass(250);
    expect(server.queries()).toEqual(["", "xyz"]);

    await answer(server.request(1), { options: [ANN], hasMore: false });

    expect(field()).toHaveValue("xyz");
    expect(optionNames()).toEqual(["Ann"]);
  });

  it.each([
    ["en", "Type more to narrow the list"],
    ["pl", "Wpisz więcej, aby zawęzić listę"],
  ] as const)(
    "asks in %s after the options for more letters when there are more people: %s",
    async (locale, more) => {
      const { user, server } = renderField({}, locale);
      await user.click(field());

      await answer(server.request(0), { options: [ADA, ANN], hasMore: true });

      const hint = await screen.findByText(more);
      expect(hint.closest('[role="status"]')).toBeInTheDocument();
      expect(announcedTexts()).toEqual([more]);
      const [, lastOption] = screen.getAllByRole("option");
      expect(
        (lastOption?.compareDocumentPosition(hint) ?? 0) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it.each([
    ["en", "Nothing found", "Searching…"],
    ["pl", "Brak wyników", "Szukam…"],
  ] as const)(
    "says in %s that nobody was found: %s, but not while it searches",
    async (locale, empty, searching) => {
      const { user, server } = renderField({}, locale);
      await user.click(field());
      expect(screen.queryByText(empty)).toBeNull();

      await answer(server.request(0), { options: [], hasMore: false });

      expect(
        (await screen.findByText(empty)).closest('[role="status"]'),
      ).toBeInTheDocument();
      expect(announcedTexts()).toEqual([empty]);
      expect(optionNames()).toEqual([]);

      await user.keyboard("ann");
      await pass(300);
      expect(announcedTexts()).toEqual([searching]);
    },
  );

  it("announces each change in one element that stays while the list is open", async () => {
    const { user, server } = renderField();
    await user.click(field());
    const status = (await screen.findByText("Searching…")).closest(
      '[role="status"]',
    );

    await answer(server.request(0), { options: [ADA], hasMore: false });
    expect(status).toBeInTheDocument();
    expect(status).toHaveTextContent(/^$/);

    await user.keyboard("ann");
    expect(status).toHaveTextContent(/^Searching…$/);
    await pass(250);
    await answer(server.request(1), { options: [ANN], hasMore: true });
    expect(status).toHaveTextContent(/^Type more to narrow the list$/);

    await user.keyboard("a");
    await pass(250);
    await fail(server.request(2));
    expect(status).toHaveTextContent(/^The list could not be loaded$/);
  });
});

describe("SearchableSelect with search: a failed search", () => {
  it.each([
    ["en", "The list could not be loaded", "Try again"],
    ["pl", "Nie udało się wczytać listy", "Spróbuj ponownie"],
  ] as const)(
    "says in %s: %s, with the button %s and without the old options",
    async (locale, error, retry) => {
      const { user, server, onChange } = renderField(
        { value: "1", selected: ANN },
        locale,
      );
      await user.click(field());
      await answer(server.request(0), { options: [ADA, ANN], hasMore: false });
      expect(screen.queryByRole("button", { name: retry })).toBeNull();
      await typeOver(user, "x");
      await pass(250);
      expect(server.queries()).toEqual(["", "x"]);

      await fail(server.request(1));

      const status = (await screen.findByText(error)).closest(
        '[role="status"]',
      );
      expect(status).toBeInTheDocument();
      expect(announcedTexts()).toEqual([error]);
      const button = screen.getByRole("button", { name: retry });
      expect(status).not.toContainElement(button);
      expect(optionNames()).toEqual([]);
      expect(submittedPerson()).toEqual(["1"]);
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  const retries: [string, (user: User) => Promise<void>][] = [
    [
      "a click on Try again",
      (user) => user.click(screen.getByRole("button", { name: "Try again" })),
    ],
    ["Enter in the field", (user) => user.keyboard("{Enter}")],
  ];

  it.each(retries)(
    "%s searches for the same text and leaves the person in the open list",
    async (_label, retry) => {
      const { user, server, onChange, onSubmit } = renderField();
      await user.click(field());
      await user.keyboard("ann");
      await pass(250);
      await fail(server.request(1));

      await retry(user);

      expect(server.queries()).toEqual(["", "ann", "ann"]);
      expectListOpen();
      expect(field()).toHaveFocus();
      expect(field()).toHaveValue("ann");
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();

      await answer(server.request(2), { options: [ANN], hasMore: false });

      expect(optionNames()).toEqual(["Ann"]);
      expect(onChange).not.toHaveBeenCalled();
      expect(onSubmit).not.toHaveBeenCalled();
    },
  );
});

describe("SearchableSelect with search: leaving a failed search", () => {
  it("Tab from the last field of the page does not stop on Try again", async () => {
    const { user, server } = renderFieldOfPage();
    await user.click(field());
    await fail(server.request(0));
    const retry = screen.getByRole("button", { name: "Try again" });
    expect(field()).toHaveFocus();

    await user.tab();

    expect(field()).not.toHaveFocus();
    expect(retry).not.toHaveFocus();
  });
});

describe("SearchableSelect with search: choosing", () => {
  it("Enter waits for the answer to the typed text, then chooses, then submits", async () => {
    const { user, server, onChange, onSubmit } = renderField();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });

    await user.keyboard("ann{Enter}");
    expectListOpen();
    await pass(250);
    await user.keyboard("{Enter}");

    expectListOpen();
    expect(field()).toHaveValue("ann");
    expect(server.queries()).toEqual(["", "ann"]);
    expect(onChange).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    await answer(server.request(1), { options: [ANN], hasMore: false });
    await user.keyboard("{Enter}");

    expectListClosed();
    expect(onChange.mock.calls).toEqual([["1"]]);
    expect(field()).toHaveValue("Ann");
    expect(onSubmit).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("Enter during the first search neither submits the form nor closes the list", async () => {
    const { user, onChange, onSubmit } = renderField();
    await user.click(field());

    await user.keyboard("{Enter}");

    expectListOpen();
    expect(onChange).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it.each([
    ["during a search", async () => {}],
    ["after a failed search", fail],
  ])(
    "Enter submits the form once when the list was closed with Escape %s",
    async (_label, finish) => {
      const { user, server, onSubmit } = renderField();
      await user.click(field());
      await finish(server.request(0));
      await user.keyboard("{Escape}");
      await pass(1_000);
      expectListClosed();

      await user.keyboard("{Enter}");
      await pass(1_000);

      expect(onSubmit).toHaveBeenCalledTimes(1);
      expect(server.queries()).toEqual([""]);
      expectListClosed();
    },
  );

  it("a click on an old option during a search chooses it and stops the search", async () => {
    const { user, server, onChange } = renderField();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });
    await user.keyboard("ann");
    await pass(250);
    await screen.findByText("Searching…");

    await user.click(screen.getByRole("option", { name: "Ada" }));

    expectListClosed();
    expect(onChange.mock.calls).toEqual([["2"]]);
    expect(field()).toHaveValue("Ada");
    expect(server.request(1).signal.aborted).toBe(true);
  });

  it("the arrows choose the second person, and the choice starts no search", async () => {
    const { user, server, onChange } = renderField();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });

    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await pass(1_000);

    expectListClosed();
    expect(onChange.mock.calls).toEqual([["1"]]);
    expect(field()).toHaveValue("Ann");
    expect(server.queries()).toEqual([""]);
  });

  it("Enter in a list opened again keeps the chosen person when the order of the people changed", async () => {
    const { user, server, onChange } = renderField({
      value: "1",
      selected: ANN,
    });
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });
    await user.keyboard("{Escape}");
    await pass(1_000);
    expectListClosed();

    await user.click(field());
    expectListOpen();
    await answer(server.request(1), { options: [ANN, ADA], hasMore: false });
    await user.keyboard("{Enter}");
    await pass(1_000);

    expect(onChange).not.toHaveBeenCalledWith("2");
    expect(field()).toHaveValue("Ann");
    expect(submittedPerson()).toEqual(["1"]);
  });
});

describe("SearchableSelect with search: the name in the field", () => {
  it("a newer name in the answer does not replace the text being typed or the shown name", async () => {
    const { user, server, onChange } = renderField({
      value: "1",
      selected: { value: "1", label: "Old name" },
    });
    await typeOver(user, "x");
    await pass(250);
    expect(server.queries()).toEqual(["", "x"]);

    await answer(server.request(1), {
      options: [{ value: "1", label: "New name" }],
      hasMore: false,
    });

    expect(optionNames()).toEqual(["New name"]);
    expect(field()).toHaveValue("x");

    await user.tab();
    await pass(1_000);

    expect(field()).toHaveValue("Old name");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("the name of a chosen person stays when the next search does not find that person", async () => {
    const { user, server } = renderField();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });
    await user.click(screen.getByRole("option", { name: "Ann" }));
    await pass(1_000);

    await typeOver(user, "ad");
    await pass(250);
    expect(server.queries()).toEqual(["", "", "ad"]);
    await answer(server.request(2), { options: [ADA], hasMore: false });
    expect(optionNames()).toEqual(["Ada"]);
    await user.tab();
    await pass(1_000);

    expect(field()).toHaveValue("Ann");
    expect(submittedPerson()).toEqual(["1"]);
  });

  it("the name from the page replaces the name of the clicked option", async () => {
    const { user, server, onChange, pageSets } = renderFieldOfPage();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });
    await user.click(screen.getByRole("option", { name: "Ann" }));
    await pass(1_000);
    expect(field()).toHaveValue("Ann");

    pageSets({ value: "1", selected: { value: "1", label: "Ann Smith" } });

    expect(field()).toHaveValue("Ann Smith");
    expect(onChange.mock.calls).toEqual([["1"]]);
  });

  it("shows the id when nobody knows the name", () => {
    renderField({ value: "7", selected: null });

    expect(field()).toHaveValue("7");
  });
});

describe("SearchableSelect with search: when a search starts and stops", () => {
  it("a new search function starts nothing, the next key uses it", async () => {
    const { user, server, pageSearchesWith } = renderField();
    const newServer = pendingServer();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });

    pageSearchesWith(newServer.search);
    await pass(1_000);

    expect(optionNames()).toEqual(["Ada", "Ann"]);
    expect(newServer.queries()).toEqual([]);

    await user.keyboard("a");
    await pass(250);

    expect(server.queries()).toEqual([""]);
    expect(newServer.queries()).toEqual(["a"]);
  });

  it.each([
    ["Escape", "{Escape}"],
    ["Tab", "{Tab}"],
  ])("%s stops the running search", async (_label, key) => {
    const { user, server } = renderField();
    await user.click(field());
    expect(server.request(0).signal.aborted).toBe(false);

    await user.keyboard(key);
    await pass(1_000);

    expectListClosed();
    expect(server.request(0).signal.aborted).toBe(true);
    expect(server.queries()).toEqual([""]);
  });

  it("leaving the page stops the running search", async () => {
    const { user, server, unmount } = renderField();
    await user.click(field());
    expect(server.request(0).signal.aborted).toBe(false);

    unmount();

    expect(server.request(0).signal.aborted).toBe(true);
  });

  it("leaving the page right after a key sends no search", async () => {
    const { user, server, unmount } = renderField();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });
    await user.keyboard("a");

    unmount();
    await pass(1_000);

    expect(server.queries()).toEqual([""]);
  });

  const attempts: [string, (user: User) => Promise<void>][] = [
    ["a click", (user) => user.click(field())],
    ["typing", (user) => user.keyboard("ann")],
    ["Arrow Down", (user) => user.keyboard("{ArrowDown}")],
    ["Arrow Up", (user) => user.keyboard("{ArrowUp}")],
  ];

  describe.each([
    ["read only", { readOnly: true }],
    ["disabled", { disabled: true }],
  ])("%s", (_state, props) => {
    it.each(attempts)(
      "asks the server for nothing on %s",
      async (_label, attempt) => {
        const { user, server, onChange } = renderField({
          value: "1",
          selected: ANN,
          ...props,
        });
        await user.tab();

        await attempt(user);
        await pass(1_000);

        expect(server.queries()).toEqual([]);
        expect(optionNames()).toEqual([]);
        expect(field()).toHaveValue("Ann");
        expect(onChange).not.toHaveBeenCalled();
      },
    );
  });

  it("deleting the whole text of a closed field clears the value without a search", async () => {
    const { user, server, onChange } = renderField({
      value: "1",
      selected: ANN,
    });

    await user.clear(field());
    await pass(1_000);

    expect(onChange.mock.calls).toEqual([[null]]);
    expect(field()).toHaveValue("");
    expect(server.queries()).toEqual([]);
  });

  it("a person set by the page while the list is open is not searched", async () => {
    const { user, server, onChange, pageSets } = renderFieldOfPage();
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });

    pageSets({ value: "1", selected: ANN });
    await pass(1_000);

    expect(field()).toHaveValue("Ann");
    expectListOpen();
    expect(server.queries()).toEqual([""]);
    expect(announcedTexts()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("deleting the name of a person found by typing does not search in the closed list", async () => {
    const { user, server, onChange } = renderField();
    await user.click(field());
    await user.keyboard("ann");
    await pass(250);
    await answer(server.request(1), { options: [ANN], hasMore: false });
    await user.click(screen.getByRole("option", { name: "Ann" }));
    await pass(1_000);
    expectListClosed();

    await user.clear(field());
    await pass(1_000);

    expect(onChange.mock.calls).toEqual([["1"], [null]]);
    expect(server.queries()).toEqual(["", "ann"]);
    expectListClosed();
  });

  it("Clear in a closed field clears the value and leaves the list closed without a search", async () => {
    const { user, server, onChange } = renderField({
      value: "1",
      selected: ANN,
    });

    await user.click(screen.getByRole("button", { name: "Clear" }));
    await pass(1_000);

    expect(onChange.mock.calls).toEqual([[null]]);
    expect(field()).toHaveValue("");
    expect(server.queries()).toEqual([]);
    expectListClosed();
  });

  it("Clear in an open list clears the value and shows everybody again", async () => {
    const { user, server, onChange } = renderField({
      value: "1",
      selected: ANN,
    });
    await user.click(field());
    await answer(server.request(0), { options: [ADA, ANN], hasMore: false });

    await user.click(screen.getByLabelText("Clear"));

    expect(onChange.mock.calls).toEqual([[null]]);
    expect(server.queries()).toEqual(["", ""]);
    expectListOpen();
    expect(field()).toHaveValue("");
    await answer(server.request(1), { options: [ADA], hasMore: false });
    expect(optionNames()).toEqual(["Ada"]);
    await pass(1_000);
    expect(server.queries()).toEqual(["", ""]);
  });
});

describe("SearchableSelect: search and options next to each other", () => {
  it("takes at most 200 letters, as many as the server reads", () => {
    renderField();

    expect(field()).toHaveAttribute("maxlength", "200");
  });

  it("with options from the page has no limit of letters and no status of a search", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(
      <TestIntlProvider locale="en" messages={coreEn}>
        <SearchableSelect
          aria-label="Person"
          options={[ADA, ANN]}
          value={null}
          onChange={() => {}}
        />
      </TestIntlProvider>,
    );
    expect(field()).not.toHaveAttribute("maxlength");

    await user.click(field());

    expect(optionNames()).toEqual(["Ada", "Ann"]);
    expect(document.querySelector('[data-slot="combobox-status"]')).toBeNull();
  });
});
