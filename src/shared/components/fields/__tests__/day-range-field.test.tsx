import { useState, type ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import type { DayRange } from "@/shared/lib/list/day-range";
import { focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
// WHY: the library copies the methods of Date when it loads, and a fake Date has none to copy.
import "react-day-picker";
import { DayRangeField } from "../day-range-field";

type Locale = "en" | "pl";
type User = ReturnType<typeof userEvent.setup>;

const WRONG_ORDER = "The first day is after the last one";
const WRONG_DATE = "Enter a date such as 12/31/2026";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2026-12-30T12:00:00.000Z"),
  });
});

afterEach(() => {
  stopFocusing();
  vi.useRealTimers();
});

function Page({
  locale = "en",
  children,
}: {
  locale?: Locale;
  children: ReactNode;
}) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={locale === "pl" ? corePl : coreEn}
    >
      <TimezoneProvider timezone="Europe/Warsaw">{children}</TimezoneProvider>
    </TestIntlProvider>
  );
}

function PageThatFollows({
  first,
  onChange,
}: {
  first: Partial<DayRange>;
  onChange: (range: DayRange) => void;
}) {
  const [range, setRange] = useState<DayRange>({
    from: first.from,
    to: first.to,
  });
  return (
    <DayRangeField
      id="created"
      label="Created"
      from={range.from}
      to={range.to}
      onChange={(next) => {
        onChange(next);
        setRange(next);
      }}
    />
  );
}

function renderRange(first: Partial<DayRange> = {}, locale: Locale = "en") {
  const onChange = vi.fn<(range: DayRange) => void>();
  render(
    <Page locale={locale}>
      <PageThatFollows first={first} onChange={onChange} />
    </Page>,
  );
  return { user: userEvent.setup(), onChange };
}

function renderLateRange(first: Partial<DayRange> = {}) {
  const onChange = vi.fn<(range: DayRange) => void>();
  const tree = ({ from, to }: Partial<DayRange>) => (
    <Page>
      <DayRangeField
        id="created"
        label="Created"
        from={from}
        to={to}
        onChange={onChange}
      />
    </Page>
  );
  const { rerender } = render(tree(first));
  return {
    user: userEvent.setup(),
    onChange,
    pageSets: (range: Partial<DayRange>) => rerender(tree(range)),
  };
}

function end(name: string): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("textbox", { name });
}

async function enter(user: User, name: string, text: string): Promise<void> {
  await user.clear(end(name));
  await user.type(end(name), text);
  await user.tab();
}

async function empty(user: User, name: string): Promise<void> {
  await user.clear(end(name));
  await user.tab();
}

async function openCalendarOf(user: User, name: string) {
  await user.click(end(name));
  await user.tab();
  await user.keyboard("{Enter}");
  await screen.findByRole("grid");
  return within(screen.getByRole("dialog", { name: "Calendar" }));
}

function markedDays(): (string | null)[] {
  return screen
    .getAllByRole("gridcell")
    .filter((cell) =>
      within(cell).getByRole("button").hasAttribute("data-in-range"),
    )
    .map((cell) => cell.getAttribute("data-day"));
}

function chosenDays(): (string | null)[] {
  return screen
    .getAllByRole("gridcell")
    .filter((cell) => cell.getAttribute("aria-selected") === "true")
    .map((cell) => cell.getAttribute("data-day"));
}

function expectWrong(name: string, message: string): void {
  expect(end(name)).toHaveAttribute("aria-invalid", "true");
  expect(end(name)).toHaveAttribute("aria-describedby", "created-error");
  expect(end(name)).toHaveAccessibleDescription(message);
}

function expectRight(name: string): void {
  expect(end(name)).not.toBeInvalid();
  expect(end(name)).toHaveAccessibleDescription("");
}

function expectNoError(): void {
  expectRight("From");
  expectRight("To");
  expect(screen.queryByText(WRONG_ORDER)).toBeNull();
  expect(screen.queryByText(WRONG_DATE)).toBeNull();
}

describe("DayRangeField: the two ends", () => {
  it("shows both days in a named group, without an error and without a call", () => {
    const { onChange } = renderRange({ from: "2026-12-01", to: "2026-12-31" });

    const group = within(screen.getByRole("group", { name: "Created" }));
    expect(group.getByRole("textbox", { name: "From" })).toHaveValue(
      "12/01/2026",
    );
    expect(group.getByRole("textbox", { name: "To" })).toHaveValue(
      "12/31/2026",
    );
    expectNoError();
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "From", "To"],
    ["pl", "Od", "Do"],
  ] as const)("has in %s the visible labels %s and %s", (locale, from, to) => {
    renderRange({}, locale);

    expect(screen.getByText(from)).toBeVisible();
    expect(screen.getByText(to)).toBeVisible();
    expect(end(from)).toHaveAttribute("id", "created-from");
    expect(end(to)).toHaveAttribute("id", "created-to");
  });

  it("has the first day before the last one", () => {
    renderRange();

    expect(screen.getAllByRole("textbox").map(({ id }) => id)).toEqual([
      "created-from",
      "created-to",
    ]);
  });

  it("gives nothing when the person only goes through the fields", async () => {
    const { user, onChange } = renderRange({
      from: "2026-12-01",
      to: "2026-12-31",
    });

    await user.click(end("From"));
    await user.click(end("To"));
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
  });

  it("gives nothing when the person only goes through empty fields", async () => {
    const { user, onChange } = renderRange();

    await user.click(end("From"));
    await user.click(end("To"));
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
    expectNoError();
  });
});

describe("DayRangeField: a right range", () => {
  it.each([
    ["leaving the field", "{Tab}"],
    ["Enter", "{Enter}"],
  ])("gives a typed first day once, on %s", async (_how, key) => {
    const { user, onChange } = renderRange({}, "pl");

    await user.type(end("Od"), "17.12.2026");
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard(key);

    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-17", to: undefined }],
    ]);

    await user.click(end("Do"));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("gives a typed last day alone", async () => {
    const { user, onChange } = renderRange();

    await enter(user, "To", "12/17/2026");

    expect(onChange.mock.calls).toEqual([
      [{ from: undefined, to: "2026-12-17" }],
    ]);
  });

  it("gives a last day from the calendar together with the first day", async () => {
    const { user, onChange } = renderRange({ from: "2026-12-01" });
    const calendar = await openCalendarOf(user, "To");

    await user.click(
      calendar.getByRole("button", { name: "Saturday, December 5, 2026" }),
    );

    await waitFor(() => expect(end("To")).toHaveValue("12/05/2026"));
    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-01", to: "2026-12-05" }],
    ]);
  });

  it("gives an end without a day when its text is deleted", async () => {
    const { user, onChange } = renderRange({
      from: "2026-12-01",
      to: "2026-12-31",
    });

    await empty(user, "To");
    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-01", to: undefined }],
    ]);

    await empty(user, "From");
    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-01", to: undefined }],
      [{ from: undefined, to: undefined }],
    ]);
    expectNoError();
  });
});

describe("DayRangeField: the first day after the last one", () => {
  it.each([
    ["en", "From", "To", "12/11/2026", "The first day is after the last one"],
    ["pl", "Od", "Do", "11.12.2026", "Pierwszy dzień jest po ostatnim"],
  ] as const)(
    "is not given and marks both ends in %s",
    async (locale, from, to, text, message) => {
      const { user, onChange } = renderRange({ to: "2026-12-10" }, locale);

      await enter(user, from, text);

      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByText(message)).toBeVisible();
      expectWrong(from, message);
      expectWrong(to, message);
      expect(end(from)).toHaveValue(text);
    },
  );

  it("goes in one call when the last day is moved after it", async () => {
    const { user, onChange } = renderRange({ to: "2026-12-10" });
    await enter(user, "From", "12/11/2026");

    await enter(user, "To", "12/20/2026");

    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-11", to: "2026-12-20" }],
    ]);
    expectNoError();
  });

  it("is right again when both ends are the same day", async () => {
    const { user, onChange } = renderRange({ to: "2026-12-10" });
    await enter(user, "From", "12/11/2026");

    await enter(user, "From", "12/10/2026");

    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-10", to: "2026-12-10" }],
    ]);
    expectNoError();
  });

  it("gives nothing when the person puts the old first day back", async () => {
    const { user, onChange } = renderRange({
      from: "2026-12-01",
      to: "2026-12-10",
    });
    await enter(user, "From", "12/11/2026");

    await enter(user, "From", "12/1/2026");

    expect(onChange).not.toHaveBeenCalled();
    expectNoError();
  });

  it("from the page is shown with the error and gives nothing", async () => {
    const { user, onChange } = renderRange({
      from: "2026-03-31",
      to: "2026-03-01",
    });

    expect(end("From")).toHaveValue("03/31/2026");
    expect(end("To")).toHaveValue("03/01/2026");
    expectWrong("From", WRONG_ORDER);
    expectWrong("To", WRONG_ORDER);

    await user.click(end("From"));
    await user.click(end("To"));
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();

    await enter(user, "To", "4/2/2026");
    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-03-31", to: "2026-04-02" }],
    ]);
    expectNoError();
  });

  it("can be chosen in the calendar, which blocks no day before the first one", async () => {
    const { user, onChange } = renderRange({ from: "2026-12-10" });
    const calendar = await openCalendarOf(user, "To");
    const earlier = calendar.getByRole("button", {
      name: "Thursday, December 3, 2026",
    });
    expect(earlier).toBeEnabled();

    await user.click(earlier);

    await waitFor(() => expect(end("To")).toHaveValue("12/03/2026"));
    expectWrong("From", WRONG_ORDER);
    expectWrong("To", WRONG_ORDER);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("DayRangeField: a text that is not a day", () => {
  it.each([
    ["en", "From", "To", "Enter a date such as 12/31/2026"],
    ["en", "To", "From", "Enter a date such as 12/31/2026"],
    ["pl", "Do", "Od", "Wpisz datę, na przykład 31.12.2026"],
  ] as const)(
    "is not given and marks in %s only the end %s, not %s",
    async (locale, wrong, other, message) => {
      const { user, onChange } = renderRange({}, locale);

      await enter(user, wrong, "4.3.26");

      expect(onChange).not.toHaveBeenCalled();
      expect(screen.getByText(message)).toBeVisible();
      expectWrong(wrong, message);
      expectRight(other);
      expect(end(wrong)).toHaveValue("4.3.26");
    },
  );

  it("shows an example of the year that the organization already has", async () => {
    vi.setSystemTime(new Date("2026-12-31T23:30:00.000Z"));
    const { user } = renderRange();

    await enter(user, "To", "4.3.26");

    expectWrong("To", "Enter a date such as 12/31/2027");
  });

  it("is forgiven without a call when the old empty text is put back", async () => {
    const { user, onChange } = renderRange({ from: "2026-12-01" });
    await enter(user, "To", "4.3.26");
    expectWrong("To", WRONG_DATE);

    await empty(user, "To");

    expect(onChange).not.toHaveBeenCalled();
    expectNoError();
  });

  it("holds back the other end until it is corrected, then both go in one call", async () => {
    const { user, onChange } = renderRange();
    await enter(user, "To", "4.3.26");

    await enter(user, "From", "12/1/2026");
    expect(onChange).not.toHaveBeenCalled();
    expectWrong("To", WRONG_DATE);
    expectRight("From");

    await enter(user, "To", "12/5/2026");
    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-01", to: "2026-12-05" }],
    ]);
    expectNoError();
  });

  it("holds back a last day while the first one is wrong", async () => {
    const { user, onChange } = renderRange();
    await enter(user, "From", "4.3.26");

    await enter(user, "To", "12/5/2026");
    expect(onChange).not.toHaveBeenCalled();
    expectWrong("From", WRONG_DATE);
    expectRight("To");

    await enter(user, "From", "12/1/2026");
    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-01", to: "2026-12-05" }],
    ]);
  });

  it("marks both ends when both are wrong, with one text", async () => {
    const { user, onChange } = renderRange();

    await enter(user, "From", "4.3.26");
    await enter(user, "To", "31.02.2026");

    expect(screen.getAllByText(WRONG_DATE)).toHaveLength(1);
    expectWrong("From", WRONG_DATE);
    expectWrong("To", WRONG_DATE);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("replaces the error about the order", async () => {
    const { user } = renderRange({ from: "2026-03-31", to: "2026-03-01" });

    await enter(user, "To", "4.3.26");

    expect(screen.queryByText(WRONG_ORDER)).toBeNull();
    expectWrong("To", WRONG_DATE);
    expectRight("From");
  });
});

describe("DayRangeField: a value that the page changes", () => {
  it("gives the first day that the page does not have yet together with the last one", async () => {
    const { user, onChange, pageSets } = renderLateRange();
    await enter(user, "From", "12/17/2026");
    await enter(user, "To", "12/20/2026");
    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-17", to: undefined }],
      [{ from: "2026-12-17", to: "2026-12-20" }],
    ]);

    pageSets({ from: "2026-12-17" });
    expect(end("From")).toHaveValue("12/17/2026");
    expect(end("To")).toHaveValue("12/20/2026");

    pageSets({ from: "2026-12-17", to: "2026-12-20" });
    expect(end("From")).toHaveValue("12/17/2026");
    expect(end("To")).toHaveValue("12/20/2026");
    await user.click(end("From"));
    await user.click(end("To"));
    await user.tab();

    expect(onChange).toHaveBeenCalledTimes(2);
    expectNoError();
  });

  it("gives the deleted first day also when the page never had it", async () => {
    const { user, onChange } = renderLateRange();
    await enter(user, "From", "12/17/2026");

    await empty(user, "From");

    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-17", to: undefined }],
      [{ from: undefined, to: undefined }],
    ]);
  });

  it("keeps a wrong text in the end whose given day comes late", async () => {
    const { user, onChange, pageSets } = renderLateRange();
    await enter(user, "From", "12/17/2026");
    await enter(user, "From", "4.3.26");

    pageSets({ from: "2026-12-17" });

    expect(end("From")).toHaveValue("4.3.26");
    expectWrong("From", WRONG_DATE);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("gives a first day again after the page dropped it", async () => {
    const { user, onChange, pageSets } = renderLateRange();
    await enter(user, "From", "12/17/2026");

    pageSets({ to: "2026-12-31" });
    expect(end("From")).toHaveValue("");
    expect(end("To")).toHaveValue("12/31/2026");
    await enter(user, "From", "12/17/2026");

    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-17", to: undefined }],
      [{ from: "2026-12-17", to: "2026-12-31" }],
    ]);
  });

  it("becomes empty when the page drops a day that came late", async () => {
    const { user, onChange, pageSets } = renderLateRange();
    await enter(user, "From", "12/17/2026");
    pageSets({ from: "2026-12-17" });

    pageSets({});

    expect(end("From")).toHaveValue("");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps a wrong text and its error when the first day comes late", async () => {
    const { user, onChange, pageSets } = renderLateRange();
    await enter(user, "From", "12/17/2026");
    await enter(user, "To", "4.3.26");

    pageSets({ from: "2026-12-17" });

    expect(end("From")).toHaveValue("12/17/2026");
    expect(end("To")).toHaveValue("4.3.26");
    expectWrong("To", WRONG_DATE);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("shows other days from the page and drops the error of the old ones", async () => {
    const { user, onChange, pageSets } = renderLateRange({
      from: "2026-12-01",
      to: "2026-12-10",
    });
    await enter(user, "From", "12/11/2026");
    expectWrong("From", WRONG_ORDER);

    pageSets({ from: "2026-11-01", to: "2026-11-30" });

    expect(end("From")).toHaveValue("11/01/2026");
    expect(end("To")).toHaveValue("11/30/2026");
    expectNoError();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("shows both days of the page also when only one of them is another day", async () => {
    const { user, onChange, pageSets } = renderLateRange({
      from: "2026-12-01",
      to: "2026-12-10",
    });
    await enter(user, "From", "12/11/2026");

    pageSets({ from: "2026-12-01", to: "2026-12-31" });

    expect(end("From")).toHaveValue("12/01/2026");
    expect(end("To")).toHaveValue("12/31/2026");
    expectNoError();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("compares the next change with the days of the page, not with the older ones", async () => {
    const { user, onChange, pageSets } = renderLateRange({
      from: "2026-12-01",
    });
    pageSets({ from: "2026-11-01" });

    await enter(user, "From", "12/1/2026");

    expect(onChange.mock.calls).toEqual([
      [{ from: "2026-12-01", to: undefined }],
    ]);
  });

  it("becomes empty when the page has no days any more", () => {
    const { onChange, pageSets } = renderLateRange({
      from: "2026-03-31",
      to: "2026-03-01",
    });

    pageSets({});

    expect(end("From")).toHaveValue("");
    expect(end("To")).toHaveValue("");
    expectNoError();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("DayRangeField: the range in the calendar", () => {
  it.each([
    ["From", "2026-12-03"],
    ["To", "2026-12-05"],
  ])(
    "is marked from the first to the last day in the calendar of %s, with only %s chosen",
    async (name, chosen) => {
      const { user } = renderRange({ from: "2026-12-03", to: "2026-12-05" });

      await openCalendarOf(user, name);

      expect(markedDays()).toEqual(["2026-12-03", "2026-12-04", "2026-12-05"]);
      expect(chosenDays()).toEqual([chosen]);
    },
  );

  it("is not marked by the old days when the new first day is refused", async () => {
    const { user, onChange } = renderRange({
      from: "2026-12-03",
      to: "2026-12-05",
    });
    await enter(user, "From", "12/11/2026");
    expect(onChange).not.toHaveBeenCalled();

    await openCalendarOf(user, "To");

    expect(markedDays()).toEqual([]);
  });

  it.each([
    ["the last day is empty", { from: "2026-12-03" }],
    ["the first day is empty", { to: "2026-12-05" }],
    [
      "the first day is after the last one",
      { from: "2026-12-05", to: "2026-12-03" },
    ],
  ])("is not marked when %s", async (_when, range) => {
    const { user } = renderRange(range);

    await openCalendarOf(user, "From");

    expect(markedDays()).toEqual([]);
  });
});
