import { useState, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Controller, useForm } from "react-hook-form";
import { TestIntlProvider } from "@/test/intl";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  SearchableSelect,
  type SearchableSelectProps,
} from "../searchable-select";

type Locale = "en" | "pl";

const COUNTRIES = [
  { value: "pl", label: "Poland" },
  { value: "de", label: "Germany" },
  { value: "lo", label: "Łódź" },
  { value: "pt", label: "Portugal" },
] as const;

function Messages({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={locale === "en" ? coreEn : corePl}
    >
      {children}
    </TestIntlProvider>
  );
}

function CountryField({
  value: initial,
  onChange,
  ...props
}: Partial<SearchableSelectProps>) {
  const [value, setValue] = useState<string | null>(initial ?? null);
  return (
    <>
      <label htmlFor="country">Country</label>
      <SearchableSelect
        id="country"
        name="country"
        options={COUNTRIES}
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
  props: Partial<SearchableSelectProps> = {},
  locale: Locale = "en",
) {
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  render(
    <Messages locale={locale}>
      <form
        aria-label="Address"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <CountryField {...props} onChange={onChange} />
        <button type="submit">Send</button>
      </form>
    </Messages>,
  );
  return { user: userEvent.setup(), onChange, onSubmit };
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("combobox", { name: "Country" });
}

function submittedCountry(): FormDataEntryValue[] {
  return new FormData(
    screen.getByRole<HTMLFormElement>("form", { name: "Address" }),
  ).getAll("country");
}

function optionNames(): (string | null)[] {
  return screen.queryAllByRole("option").map((option) => option.textContent);
}

async function listIsOpen() {
  await waitFor(() => expect(field()).toHaveAttribute("aria-expanded", "true"));
}

async function listIsClosed() {
  await waitFor(() =>
    expect(field()).toHaveAttribute("aria-expanded", "false"),
  );
  await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
}

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView = () => {};
});

describe("SearchableSelect: the value", () => {
  it("shows the label of the chosen option and gives the form its value", () => {
    renderField({ value: "de" });

    expect(field()).toHaveValue("Germany");
    expect(submittedCountry()).toEqual(["de"]);
  });

  it("shows the placeholder and gives the form an empty text when nothing is chosen", () => {
    renderField({ value: null, placeholder: "All" });

    expect(field()).toHaveValue("");
    expect(field()).toHaveAttribute("placeholder", "All");
    expect(submittedCountry()).toEqual([""]);
  });

  it("shows the label handed in for a value outside the list", () => {
    renderField({ value: "zz", selected: { value: "zz", label: "Old place" } });

    expect(field()).toHaveValue("Old place");
    expect(submittedCountry()).toEqual(["zz"]);
  });

  it("follows a value set by the page without calling back", () => {
    const onChange = vi.fn();
    const tree = (value: string | null) => (
      <Messages locale="en">
        <SearchableSelect
          aria-label="Country"
          options={COUNTRIES}
          value={value}
          onChange={onChange}
        />
      </Messages>
    );
    const { rerender } = render(tree("de"));
    expect(field()).toHaveValue("Germany");

    rerender(tree(null));
    expect(field()).toHaveValue("");

    rerender(tree("pt"));
    expect(field()).toHaveValue("Portugal");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is in the HTML of the server with the chosen label", () => {
    const page = document.createElement("div");
    page.innerHTML = renderToString(
      <Messages locale="en">
        <SearchableSelect
          aria-label="Country"
          options={COUNTRIES}
          value="de"
          onChange={() => {}}
        />
      </Messages>,
    );

    expect(
      within(page).getByRole("combobox", { name: "Country" }),
    ).toHaveAttribute("value", "Germany");
  });

  it("shows the new label of the same value", () => {
    const tree = (label: string) => (
      <Messages locale="en">
        <SearchableSelect
          aria-label="Country"
          options={[
            { value: "pl", label: "Poland" },
            { value: "de", label },
          ]}
          value="de"
          onChange={() => {}}
        />
      </Messages>
    );
    const { rerender } = render(tree("Germany"));
    expect(field()).toHaveValue("Germany");

    rerender(tree("Niemcy"));

    expect(field()).toHaveValue("Niemcy");
  });
});

describe("SearchableSelect: the list", () => {
  it("opens on a click with every option in the given order and marks the chosen one", async () => {
    const { user } = renderField({ value: "de" });

    await user.click(field());
    await listIsOpen();

    expect(optionNames()).toEqual(["Poland", "Germany", "Łódź", "Portugal"]);
    expect(
      screen
        .getAllByRole("option", { selected: true })
        .map((option) => option.textContent),
    ).toEqual(["Germany"]);
  });

  it("keeps the chosen option marked when the page builds new options on every render", async () => {
    const user = userEvent.setup();
    const tree = () => (
      <Messages locale="en">
        <SearchableSelect
          aria-label="Country"
          options={[
            { value: "pl", label: "Poland" },
            { value: "de", label: "Germany" },
          ]}
          value="de"
          onChange={() => {}}
        />
      </Messages>
    );
    const { rerender } = render(tree());
    await user.click(field());
    await listIsOpen();

    rerender(tree());
    rerender(tree());

    expect(screen.getByRole("option", { name: "Germany" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("option", { name: "Poland" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
    expect(field()).toHaveValue("Germany");
  });

  it("keeps the text being typed when the page renders again with new options", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const tree = () => (
      <Messages locale="en">
        <SearchableSelect
          aria-label="Country"
          options={[
            { value: "pl", label: "Poland" },
            { value: "de", label: "Germany" },
            { value: "pt", label: "Portugal" },
          ]}
          value="de"
          onChange={onChange}
        />
      </Messages>
    );
    const { rerender } = render(tree());
    await user.type(field(), "po", {
      initialSelectionStart: 0,
      initialSelectionEnd: 7,
    });
    await waitFor(() => expect(optionNames()).toEqual(["Poland", "Portugal"]));

    rerender(tree());

    expect(field()).toHaveValue("po");
    expect(optionNames()).toEqual(["Poland", "Portugal"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "po", ["Poland", "Portugal"]],
    ["en", "land", ["Poland"]],
    ["en", "lodz", ["Łódź"]],
    ["en", "ŁÓ", ["Łódź"]],
    ["pl", "lodz", ["Łódź"]],
    ["pl", "ŁÓ", ["Łódź"]],
  ] as const)("in %s typing %s leaves %j", async (locale, text, expected) => {
    const { user } = renderField({}, locale);

    await user.type(field(), text);

    await waitFor(() => expect(optionNames()).toEqual(expected));
  });

  it.each([
    ["en", "Nothing found"],
    ["pl", "Brak wyników"],
  ] as const)(
    "announces in %s a text without a match: %s, and forgets the text on leaving",
    async (locale, text) => {
      const { user, onChange } = renderField({ value: "de" }, locale);
      await user.click(field());
      await listIsOpen();
      expect(screen.queryByText(text)).toBeNull();

      await user.type(field(), "x");

      const announced = await screen.findByText(text);
      expect(announced.closest('[role="status"]')).toBeInTheDocument();
      expect(optionNames()).toEqual([]);

      await user.tab();

      await waitFor(() => expect(field()).toHaveValue("Germany"));
      expect(onChange).not.toHaveBeenCalled();
      expect(submittedCountry()).toEqual(["de"]);
    },
  );

  it.each([
    ["Arrow Down", "{ArrowDown}"],
    ["Arrow Up", "{ArrowUp}"],
  ])("opens on %s in an empty field reached by Tab", async (_label, key) => {
    const { user, onChange } = renderField();
    await user.tab();
    expect(field()).toHaveFocus();
    expect(field()).toHaveAttribute("aria-expanded", "false");

    await user.keyboard(key);

    await listIsOpen();
    expect(optionNames()).toEqual(["Poland", "Germany", "Łódź", "Portugal"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("filters by the letters of the page's language", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider locale="sv" messages={coreEn}>
        <SearchableSelect
          aria-label="Country"
          options={[
            { value: "ax", label: "Åland" },
            { value: "al", label: "Aland" },
          ]}
          value={null}
          onChange={() => {}}
        />
      </TestIntlProvider>,
    );

    await user.type(field(), "al");

    await waitFor(() => expect(optionNames()).toEqual(["Aland"]));
  });
});

describe("SearchableSelect: choosing", () => {
  it("Enter takes the first match without sending the form, a second Enter sends it", async () => {
    const { user, onChange, onSubmit } = renderField();

    await user.type(field(), "por");
    await waitFor(() => expect(optionNames()).toEqual(["Portugal"]));
    await user.keyboard("{Enter}");

    await listIsClosed();
    expect(onChange.mock.calls).toEqual([["pt"]]);
    expect(field()).toHaveValue("Portugal");
    expect(field()).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.keyboard("{Enter}");

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("a click on an option gives its value", async () => {
    const { user, onChange } = renderField();

    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Łódź" }));

    await listIsClosed();
    expect(onChange.mock.calls).toEqual([["lo"]]);
    expect(field()).toHaveValue("Łódź");
    expect(submittedCountry()).toEqual(["lo"]);
  });

  it("the arrows move through the list of an empty field", async () => {
    const { user, onChange } = renderField();

    await user.click(field());
    await listIsOpen();
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    await listIsClosed();
    expect(onChange.mock.calls).toEqual([["de"]]);
    expect(field()).toHaveValue("Germany");
  });

  it("typing over the whole text calls back once, with the new value", async () => {
    const { user, onChange } = renderField({ value: "de" });

    await user.type(field(), "por", {
      initialSelectionStart: 0,
      initialSelectionEnd: 7,
    });
    await waitFor(() => expect(optionNames()).toEqual(["Portugal"]));
    await user.keyboard("{Enter}");

    await listIsClosed();
    expect(onChange.mock.calls).toEqual([["pt"]]);
    expect(field()).toHaveValue("Portugal");
  });
});

describe("SearchableSelect: clearing", () => {
  it("deleting the whole text clears once, and leaving the field does not clear again", async () => {
    const { user, onChange } = renderField({ value: "de" });

    await user.clear(field());
    expect(onChange.mock.calls).toEqual([[null]]);

    await user.tab();

    await listIsClosed();
    expect(field()).not.toHaveFocus();
    expect(field()).toHaveValue("");
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(submittedCountry()).toEqual([""]);
  });

  it.each([
    ["en", "Clear", "Show the list"],
    ["pl", "Wyczyść", "Pokaż listę"],
  ] as const)(
    "in %s the button %s empties the field and gives way to %s",
    async (locale, clear, open) => {
      const { user, onChange } = renderField({ value: "de" }, locale);
      expect(screen.queryByRole("button", { name: open })).toBeNull();

      await user.click(screen.getByRole("button", { name: clear }));

      expect(onChange.mock.calls).toEqual([[null]]);
      expect(field()).toHaveValue("");
      expect(field()).toHaveFocus();
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: clear })).toBeNull(),
      );
      expect(screen.getByRole("button", { name: open })).toBeInTheDocument();
    },
  );

  it.each([
    ["en", "Clear", "Show the list"],
    ["pl", "Wyczyść", "Pokaż listę"],
  ] as const)(
    "in %s an empty field has no button %s, and %s opens the list",
    async (locale, clear, open) => {
      const { user, onChange } = renderField({}, locale);
      expect(screen.queryByRole("button", { name: clear })).toBeNull();

      await user.click(screen.getByRole("button", { name: open }));

      expect(await screen.findAllByRole("option")).toHaveLength(4);
      expect(onChange).not.toHaveBeenCalled();
    },
  );
});

describe("SearchableSelect: a value that changes later than the choice", () => {
  const WITHOUT_POLAND = [
    { value: "de", label: "Germany" },
    { value: "pt", label: "Portugal" },
  ];

  function renderLateField(initial: string | null = "de") {
    const onChange = vi.fn();
    const tree = (
      value: string | null,
      options: SearchableSelectProps["options"] = COUNTRIES,
    ) => (
      <Messages locale="en">
        <form aria-label="Address">
          <SearchableSelect
            aria-label="Country"
            name="country"
            options={options}
            value={value}
            onChange={onChange}
          />
        </form>
      </Messages>
    );
    const { rerender } = render(tree(initial));
    return {
      user: userEvent.setup(),
      onChange,
      pageSets: (...page: Parameters<typeof tree>) => rerender(tree(...page)),
    };
  }

  it("a deleted text stays deleted, and the next letters survive the late value", async () => {
    const { user, onChange, pageSets } = renderLateField();

    await user.clear(field());
    expect(onChange.mock.calls).toEqual([[null]]);
    expect(field()).toHaveValue("");
    expect(submittedCountry()).toEqual([""]);

    await user.keyboard("p");
    expect(field()).toHaveValue("p");
    pageSets("de");
    expect(field()).toHaveValue("p");

    pageSets(null);

    expect(field()).toHaveValue("p");
    expect(submittedCountry()).toEqual([""]);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("shows the choice at once and does not call back again when the value follows", async () => {
    const { user, onChange, pageSets } = renderLateField();

    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Poland" }));
    await listIsClosed();
    expect(field()).toHaveValue("Poland");
    expect(submittedCountry()).toEqual(["pl"]);

    pageSets("de");
    expect(field()).toHaveValue("Poland");

    pageSets("pl");

    expect(field()).toHaveValue("Poland");
    expect(submittedCountry()).toEqual(["pl"]);
    expect(onChange.mock.calls).toEqual([["pl"]]);
  });

  it("gives way to another value set by the page after the choice", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Poland" }));
    await listIsClosed();
    expect(field()).toHaveValue("Poland");

    pageSets("pt");

    expect(field()).toHaveValue("Portugal");
    expect(submittedCountry()).toEqual(["pt"]);
    expect(onChange.mock.calls).toEqual([["pl"]]);
  });

  it("goes back to the first value when the page returns to it after the choice arrived", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Poland" }));
    await listIsClosed();
    pageSets("pl");

    pageSets("de");

    expect(field()).toHaveValue("Germany");
    expect(submittedCountry()).toEqual(["de"]);
    expect(onChange.mock.calls).toEqual([["pl"]]);
  });

  it("keeps the label of a choice whose option leaves the list together with the new value", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Poland" }));
    await listIsClosed();

    pageSets("pl", WITHOUT_POLAND);

    expect(field()).toHaveValue("Poland");
    expect(submittedCountry()).toEqual(["pl"]);
    expect(onChange.mock.calls).toEqual([["pl"]]);
  });

  it("keeps the label of a choice whose option leaves the list before the new value", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Poland" }));
    await listIsClosed();

    pageSets("de", WITHOUT_POLAND);
    expect(field()).toHaveValue("Poland");
    expect(submittedCountry()).toEqual(["pl"]);

    pageSets("pl", WITHOUT_POLAND);
    expect(field()).toHaveValue("Poland");
    expect(submittedCountry()).toEqual(["pl"]);
    expect(onChange.mock.calls).toEqual([["pl"]]);
  });

  it("typing in an empty field and deleting the text does not call back", async () => {
    const { user, onChange } = renderLateField(null);

    await user.type(field(), "x");
    expect(field()).toHaveValue("x");
    await user.keyboard("{Backspace}");

    expect(field()).toHaveValue("");
    expect(submittedCountry()).toEqual([""]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("typing and deleting after a clear does not clear again while the value is late", async () => {
    const { user, onChange } = renderLateField();
    await user.clear(field());
    expect(onChange.mock.calls).toEqual([[null]]);

    await user.keyboard("x{Backspace}");

    expect(field()).toHaveValue("");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("calls back again when a refused choice is chosen once more", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Poland" }));
    await listIsClosed();
    pageSets("de");
    expect(field()).toHaveValue("Poland");

    await user.click(field());
    await user.click(await screen.findByRole("option", { name: "Poland" }));
    await listIsClosed();

    expect(onChange.mock.calls).toEqual([["pl"], ["pl"]]);
    expect(field()).toHaveValue("Poland");
  });

  describe("with a label handed in by the page", () => {
    function renderLabelledField() {
      const tree = (
        page: Pick<SearchableSelectProps, "value" | "selected" | "options">,
      ) => (
        <Messages locale="en">
          <SearchableSelect
            aria-label="Country"
            onChange={() => {}}
            {...page}
          />
        </Messages>
      );
      const germany = { value: "de", label: "Germany" };
      const { rerender } = render(
        tree({ value: "de", selected: germany, options: COUNTRIES }),
      );
      return {
        user: userEvent.setup(),
        germany,
        pageShows: (page: Parameters<typeof tree>[0]) => rerender(tree(page)),
      };
    }

    it("shows the label of the new value after an earlier choice", async () => {
      const { user, pageShows } = renderLabelledField();
      await user.click(field());
      await user.click(await screen.findByRole("option", { name: "Poland" }));
      await listIsClosed();

      pageShows({
        value: "zz",
        selected: { value: "zz", label: "Old place" },
        options: COUNTRIES,
      });

      expect(field()).toHaveValue("Old place");
    });

    it("keeps the label of the choice while the page still hands in the old one", async () => {
      const { user, germany, pageShows } = renderLabelledField();
      await user.click(field());
      await user.click(await screen.findByRole("option", { name: "Poland" }));
      await listIsClosed();

      pageShows({ value: "de", selected: germany, options: WITHOUT_POLAND });

      expect(field()).toHaveValue("Poland");
    });
  });
});

describe("SearchableSelect: Escape", () => {
  it("closes the list and never clears the value", async () => {
    const { user, onChange } = renderField({ value: "de" });
    await user.click(field());
    await listIsOpen();

    await user.keyboard("{Escape}");
    await listIsClosed();
    expect(field()).toHaveValue("Germany");

    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");

    expect(field()).toHaveValue("Germany");
    expect(submittedCountry()).toEqual(["de"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("in a dialog closes the list first and the dialog second", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function AddressDialog() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent>
            <DialogTitle>Edit address</DialogTitle>
            <CountryField value="de" onChange={onChange} />
          </DialogContent>
        </Dialog>
      );
    }
    render(
      <Messages locale="en">
        <AddressDialog />
      </Messages>,
    );
    await user.click(field());
    await listIsOpen();

    await user.keyboard("{Escape}");
    await listIsClosed();
    expect(
      screen.getByRole("dialog", { name: "Edit address" }),
    ).toBeInTheDocument();
    expect(field()).toHaveValue("Germany");

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByText("Edit address")).toBeNull());
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SearchableSelect: a field that cannot be changed", () => {
  type User = ReturnType<typeof userEvent.setup>;
  const attempts: [string, (user: User) => Promise<void>][] = [
    ["a click", (user) => user.click(field())],
    ["Arrow Down", (user) => user.keyboard("{ArrowDown}")],
    ["Arrow Up", (user) => user.keyboard("{ArrowUp}")],
    ["typing", (user) => user.keyboard("pol")],
  ];

  it.each(attempts)(
    "read only does not open the list on %s and keeps its value",
    async (_label, attempt) => {
      const { user, onChange } = renderField({ value: "de", readOnly: true });
      await user.tab();
      expect(field()).toHaveFocus();

      await attempt(user);

      expect(field()).not.toHaveAttribute("aria-expanded", "true");
      expect(screen.queryByRole("option")).toBeNull();
      expect(field()).toHaveValue("Germany");
      expect(submittedCountry()).toEqual(["de"]);
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["with a value", "de"],
    ["without a value", null],
  ])("read only %s has no button in the field", (_label, value) => {
    renderField({ value, readOnly: true });

    expect(field()).toHaveAttribute("readonly");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show the list" })).toBeNull();
  });

  it("read only lets the person select its text", async () => {
    const { user } = renderField({ value: "de", readOnly: true });

    await user.tripleClick(field());

    expect(field()).toBeEnabled();
    expect(field()).toHaveFocus();
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe(7);
  });

  it("disabled stays closed, has no Clear button and leaves the form", async () => {
    const { user, onChange } = renderField({ value: "de", disabled: true });
    expect(field()).toBeDisabled();
    expect(field()).toHaveValue("Germany");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();

    await user.click(field());

    expect(screen.queryByRole("option")).toBeNull();
    expect(submittedCountry()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SearchableSelect: in a form with labels and errors", () => {
  it("puts the id, the ARIA attributes and the ref on the input", () => {
    const ref = vi.fn();
    render(
      <Messages locale="en">
        <label htmlFor="home-country">Country</label>
        <SearchableSelect
          id="home-country"
          ref={ref}
          options={COUNTRIES}
          value={null}
          onChange={() => {}}
          aria-required
          aria-invalid
          aria-describedby="country-error"
        />
        <p id="country-error">Choose a country</p>
      </Messages>,
    );

    expect(field()).toHaveAttribute("id", "home-country");
    expect(field()).toHaveAttribute("aria-required", "true");
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field()).toHaveAccessibleDescription("Choose a country");
    expect(ref).toHaveBeenCalledWith(field());
  });

  it("aria-required alone does not turn on the message of the browser", () => {
    renderField({ "aria-required": true });

    expect(field()).not.toHaveAttribute("required");
    expect(screen.getByRole<HTMLFormElement>("form").checkValidity()).toBe(
      true,
    );
  });

  it("gets the focus when React Hook Form refuses an empty required field", async () => {
    const user = userEvent.setup();
    const onValid = vi.fn();
    function AddressForm() {
      const { control, handleSubmit } = useForm<{ country: string | null }>({
        defaultValues: { country: null },
      });
      return (
        <form onSubmit={handleSubmit((values) => onValid(values))}>
          <Controller
            control={control}
            name="country"
            rules={{ required: true }}
            render={({ field: controlled }) => (
              <SearchableSelect
                aria-label="Country"
                options={COUNTRIES}
                {...controlled}
              />
            )}
          />
          <button type="submit">Send</button>
        </form>
      );
    }
    render(
      <Messages locale="en">
        <AddressForm />
      </Messages>,
    );

    await user.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(field()).toHaveFocus());
    expect(onValid).not.toHaveBeenCalled();
  });

  it("tells the form when the focus leaves the field", async () => {
    const onBlur = vi.fn();
    const { user } = renderField({ value: "de", onBlur });

    await user.click(field());
    await listIsOpen();
    expect(onBlur).not.toHaveBeenCalled();

    await user.tab();

    await waitFor(() => expect(onBlur).toHaveBeenCalledTimes(1));
  });
});
