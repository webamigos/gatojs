import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusLikeABrowser } from "@/test/browser-focus";
import { Calendar, type CalendarProps } from "../calendar";

const PREVIOUS = "Previous month";
const NEXT = "Next month";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
  vi.unstubAllEnvs();
});

function renderCalendar(props: Partial<CalendarProps> = {}) {
  const onChoose = vi.fn();
  const { container } = render(
    <Calendar
      value="2026-03-04"
      today="2026-03-10"
      locale="en"
      previousMonthLabel={PREVIOUS}
      nextMonthLabel={NEXT}
      onChoose={onChoose}
      {...props}
    />,
  );
  return { user: userEvent.setup(), onChoose, container };
}

function dayButton(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function cellDays(): (string | null)[] {
  return screen
    .getAllByRole("gridcell")
    .map((cell) => cell.getAttribute("data-day"));
}

function chosenDays(): (string | null)[] {
  return screen
    .getAllByRole("gridcell")
    .filter((cell) => cell.getAttribute("aria-selected") === "true")
    .map((cell) => cell.getAttribute("data-day"));
}

function markedDays(): (string | null)[] {
  return screen
    .getAllByRole("gridcell")
    .filter((cell) =>
      within(cell).getByRole("button").hasAttribute("data-in-range"),
    )
    .map((cell) => cell.getAttribute("data-day"));
}

function todayNames(): (string | null)[] {
  return screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-current") === "date")
    .map((button) => button.getAttribute("aria-label"));
}

// WHY: the library hides the row of weekdays from a screen reader, so the query has to say so.
function weekdayHeaders(): HTMLElement[] {
  return screen.getAllByRole("columnheader", { hidden: true });
}

describe("Calendar: the month", () => {
  it("in English starts with Sunday and names the month and the weekdays", () => {
    const { container } = renderCalendar();

    expect(screen.getByRole("grid", { name: "March 2026" })).toBeVisible();
    expect(weekdayHeaders().map((header) => header.textContent)).toEqual([
      "S",
      "M",
      "T",
      "W",
      "T",
      "F",
      "S",
    ]);
    expect(
      weekdayHeaders().map((header) => header.getAttribute("aria-label")),
    ).toEqual([
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ]);
    expect(cellDays()[0]).toBe("2026-03-01");
    expect(container.firstElementChild).toHaveAttribute("lang", "en");
  });

  it("in Polish starts with Monday and names the month and the weekdays", () => {
    const { container } = renderCalendar({ locale: "pl" });

    expect(screen.getByRole("grid", { name: "marzec 2026" })).toBeVisible();
    expect(weekdayHeaders().map((header) => header.textContent)).toEqual([
      "P",
      "W",
      "Ś",
      "C",
      "P",
      "S",
      "N",
    ]);
    expect(
      weekdayHeaders().map((header) => header.getAttribute("aria-label")),
    ).toEqual([
      "poniedziałek",
      "wtorek",
      "środa",
      "czwartek",
      "piątek",
      "sobota",
      "niedziela",
    ]);
    expect(cellDays()[0]).toBe("2026-02-23");
    expect(container.firstElementChild).toHaveAttribute("lang", "pl");
  });

  it("shows the number of the day alone, in the digits of the language", () => {
    renderCalendar({ locale: "ja" });

    expect(
      within(
        screen
          .getAllByRole("gridcell")
          .find((cell) => cell.getAttribute("data-day") === "2026-03-04")!,
      ).getByRole("button"),
    ).toHaveTextContent(/^4$/);
  });

  it("announces the month in the language of the page", () => {
    renderCalendar({ locale: "pl" });

    expect(screen.getByRole("status")).toHaveTextContent(/^marzec 2026$/);
  });

  it("shows the number of the day in Persian digits on a Persian page", () => {
    renderCalendar({ locale: "fa" });

    expect(
      within(
        screen
          .getAllByRole("gridcell")
          .find((cell) => cell.getAttribute("data-day") === "2026-03-04")!,
      ).getByRole("button"),
    ).toHaveTextContent(/^۴$/);
  });

  it("has an arrow to the left for the previous month and to the right for the next one", () => {
    renderCalendar();

    expect(
      dayButton(PREVIOUS).querySelector(".lucide-chevron-left"),
    ).toBeInTheDocument();
    expect(
      dayButton(NEXT).querySelector(".lucide-chevron-right"),
    ).toBeInTheDocument();
  });

  it("marks only the chosen day as chosen and only today as today", () => {
    renderCalendar();

    expect(chosenDays()).toEqual(["2026-03-04"]);
    expect(todayNames()).toEqual(["Tuesday, March 10, 2026"]);
    expect(dayButton("Wednesday, March 4, 2026")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /Today|selected/i }),
    ).toBeNull();
  });
});

describe("Calendar: a click", () => {
  it("on another day gives that day once", async () => {
    const { user, onChoose } = renderCalendar();

    await user.click(dayButton("Thursday, March 5, 2026"));

    expect(onChoose.mock.calls).toEqual([["2026-03-05"]]);
  });

  it("on the chosen day gives the same day and does not clear it", async () => {
    const { user, onChoose } = renderCalendar();

    await user.click(dayButton("Wednesday, March 4, 2026"));

    expect(onChoose.mock.calls).toEqual([["2026-03-04"]]);
  });

  it("on a day of the next month gives that day", async () => {
    const { user, onChoose } = renderCalendar();

    await user.click(dayButton("Saturday, April 4, 2026"));

    expect(onChoose.mock.calls).toEqual([["2026-04-04"]]);
  });
});

describe("Calendar: a computer in another time zone", () => {
  it.each([
    ["Pacific/Kiritimati", 4],
    ["America/New_York", 3],
    ["UTC", 4],
  ])(
    "in %s shows and gives the same days",
    async (zone, localDateOfUtcMidnight) => {
      vi.stubEnv("TZ", zone);
      expect(new Date("2026-03-04T00:00:00.000Z").getDate()).toBe(
        localDateOfUtcMidnight,
      );
      const { user, onChoose } = renderCalendar();

      expect(screen.getByRole("grid", { name: "March 2026" })).toBeVisible();
      expect(cellDays()[0]).toBe("2026-03-01");
      expect(chosenDays()).toEqual(["2026-03-04"]);
      expect(todayNames()).toEqual(["Tuesday, March 10, 2026"]);

      await user.click(dayButton("Thursday, March 5, 2026"));
      await user.click(dayButton("Wednesday, March 4, 2026"));
      await user.click(dayButton("Saturday, April 4, 2026"));

      expect(onChoose.mock.calls).toEqual([
        ["2026-03-05"],
        ["2026-03-04"],
        ["2026-04-04"],
      ]);
    },
  );
});

describe("Calendar: the keyboard", () => {
  it.each([
    ["Arrow Right", "en", "{ArrowRight}", "Thursday, March 5, 2026"],
    ["Arrow Down", "en", "{ArrowDown}", "Wednesday, March 11, 2026"],
    ["Page Down", "en", "{PageDown}", "Saturday, April 4, 2026"],
    ["Page Up", "en", "{PageUp}", "Wednesday, February 4, 2026"],
    [
      "Shift and Page Down",
      "en",
      "{Shift>}{PageDown}{/Shift}",
      "Thursday, March 4, 2027",
    ],
    [
      "Shift and Page Up",
      "en",
      "{Shift>}{PageUp}{/Shift}",
      "Tuesday, March 4, 2025",
    ],
    ["Home", "en", "{Home}", "Sunday, March 1, 2026"],
    ["Home", "pl", "{Home}", "poniedziałek, 2 marca 2026"],
    ["End", "en", "{End}", "Saturday, March 7, 2026"],
    ["End", "pl", "{End}", "niedziela, 8 marca 2026"],
  ])(
    "%s in %s (%s) moves the focus from March 4 to %s and chooses nothing",
    async (_key, locale, keys, expected) => {
      const { user, onChoose } = renderCalendar({ locale, autoFocus: true });
      expect(
        dayButton(
          locale === "pl" ? "środa, 4 marca 2026" : "Wednesday, March 4, 2026",
        ),
      ).toHaveFocus();

      await user.keyboard(keys);

      expect(dayButton(expected)).toHaveFocus();
      expect(onChoose).not.toHaveBeenCalled();
    },
  );

  it("Page Down from January 31 goes to the last day of February", async () => {
    const { user, onChoose } = renderCalendar({
      value: "2026-01-31",
      autoFocus: true,
    });

    await user.keyboard("{PageDown}");

    expect(dayButton("Saturday, February 28, 2026")).toHaveFocus();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it.each([
    ["Enter", "{Enter}"],
    ["Space", " "],
  ])("%s chooses the focused day once", async (_name, key) => {
    const { user, onChoose } = renderCalendar({ autoFocus: true });
    await user.keyboard("{ArrowRight}");
    expect(onChoose).not.toHaveBeenCalled();

    await user.keyboard(key);

    expect(onChoose.mock.calls).toEqual([["2026-03-05"]]);
  });

  it("does not take the focus on its own", () => {
    renderCalendar();

    expect(document.body).toHaveFocus();
  });
});

describe("Calendar: another month", () => {
  it.each([
    [NEXT, "April 2026"],
    [PREVIOUS, "February 2026"],
  ])(
    "the button %s shows and announces %s, keeps the focus and chooses nothing",
    async (label, month) => {
      const { user, onChoose } = renderCalendar();

      await user.click(dayButton(label));

      expect(screen.getByRole("grid", { name: month })).toBeVisible();
      expect(dayButton(label)).toHaveFocus();
      expect(
        screen.getAllByRole("status").map((status) => status.textContent),
      ).toEqual([month]);
      expect(onChoose).not.toHaveBeenCalled();
    },
  );
});

describe("Calendar: the first and the last day", () => {
  const LIMITS = { min: "2026-03-03", max: "2026-03-20" };

  it("disables the days outside of them and both month buttons", async () => {
    const { user, onChoose } = renderCalendar(LIMITS);

    expect(dayButton("Monday, March 2, 2026")).toBeDisabled();
    expect(dayButton("Tuesday, March 3, 2026")).toBeEnabled();
    expect(dayButton("Friday, March 20, 2026")).toBeEnabled();
    expect(dayButton("Saturday, March 21, 2026")).toBeDisabled();
    expect(dayButton(PREVIOUS)).toHaveAttribute("aria-disabled", "true");
    expect(dayButton(NEXT)).toHaveAttribute("aria-disabled", "true");

    await user.click(dayButton("Monday, March 2, 2026"));

    expect(onChoose).not.toHaveBeenCalled();
  });

  it("gives the first and the last day themselves", async () => {
    const { user, onChoose } = renderCalendar(LIMITS);

    await user.click(dayButton("Tuesday, March 3, 2026"));
    await user.click(dayButton("Friday, March 20, 2026"));

    expect(onChoose.mock.calls).toEqual([["2026-03-03"], ["2026-03-20"]]);
  });

  it("does not let Arrow Left leave the first day", async () => {
    const { user, onChoose } = renderCalendar({
      ...LIMITS,
      value: "2026-03-03",
      autoFocus: true,
    });
    expect(dayButton("Tuesday, March 3, 2026")).toHaveFocus();

    await user.keyboard("{ArrowLeft}");

    expect(dayButton("Tuesday, March 3, 2026")).toHaveFocus();
    expect(onChoose).not.toHaveBeenCalled();
  });
});

describe("Calendar: a range", () => {
  it("marks the days from the first to the last one and chooses only the value", () => {
    renderCalendar({
      value: "2026-03-05",
      range: { from: "2026-03-03", to: "2026-03-05" },
    });

    expect(markedDays()).toEqual(["2026-03-03", "2026-03-04", "2026-03-05"]);
    expect(chosenDays()).toEqual(["2026-03-05"]);
  });

  it("of one day marks that day", () => {
    renderCalendar({ range: { from: "2026-03-04", to: "2026-03-04" } });

    expect(markedDays()).toEqual(["2026-03-04"]);
  });

  it("marks also the shown days of the next month", () => {
    renderCalendar({ range: { from: "2026-03-30", to: "2026-04-02" } });

    expect(markedDays()).toEqual([
      "2026-03-30",
      "2026-03-31",
      "2026-04-01",
      "2026-04-02",
    ]);
  });

  it.each(["Pacific/Kiritimati", "America/New_York"])(
    "marks the same days on a computer in %s",
    (zone) => {
      vi.stubEnv("TZ", zone);
      renderCalendar({ range: { from: "2026-03-03", to: "2026-03-05" } });

      expect(markedDays()).toEqual(["2026-03-03", "2026-03-04", "2026-03-05"]);
    },
  );

  it.each([
    ["without a last day", { from: "2026-03-03", to: "" }],
    ["without a first day", { from: "", to: "2026-03-05" }],
    ["with a text that is not a day", { from: "4.3.26", to: "2026-03-05" }],
    [
      "with a last text that is not a day",
      { from: "2026-03-03", to: "4.3.26" },
    ],
    [
      "with a last day that does not exist",
      { from: "2026-03-03", to: "2026-03-32" },
    ],
    [
      "with a day that does not exist",
      { from: "2026-02-30", to: "2026-03-05" },
    ],
    [
      "with the first day after the last one",
      { from: "2026-03-05", to: "2026-03-03" },
    ],
  ])("%s marks nothing", (_name, range) => {
    renderCalendar({ range });

    expect(screen.getByRole("grid", { name: "March 2026" })).toBeVisible();
    expect(markedDays()).toEqual([]);
  });

  it("does not stop a click on a day in it or outside of it", async () => {
    const { user, onChoose } = renderCalendar({
      range: { from: "2026-03-03", to: "2026-03-05" },
    });
    expect(markedDays()).toEqual(["2026-03-03", "2026-03-04", "2026-03-05"]);

    await user.click(dayButton("Tuesday, March 3, 2026"));
    await user.click(dayButton("Monday, March 2, 2026"));

    expect(onChoose.mock.calls).toEqual([["2026-03-03"], ["2026-03-02"]]);
  });
});

describe("Calendar: without a chosen day", () => {
  it("shows the month of today with the focus on today", () => {
    renderCalendar({ value: null, autoFocus: true });

    expect(screen.getByRole("grid", { name: "March 2026" })).toBeVisible();
    expect(dayButton("Tuesday, March 10, 2026")).toHaveFocus();
    expect(chosenDays()).toEqual([]);
  });

  it("shows the month of the first allowed day when it is after today", () => {
    renderCalendar({ value: null, min: "2026-05-01" });

    expect(screen.getByRole("grid", { name: "May 2026" })).toBeVisible();
  });
});

describe("Calendar: the ends of the calendar", () => {
  it("shows the first day of the year 100 and offers no previous month", () => {
    renderCalendar({ value: "0100-01-01" });

    expect(screen.getByRole("grid", { name: "January 100" })).toBeVisible();
    expect(dayButton(PREVIOUS)).toHaveAttribute("aria-disabled", "true");
  });

  it("shows the last day of the year 9999 and offers no next month", async () => {
    const { user } = renderCalendar({ value: "9999-12-31", autoFocus: true });

    expect(screen.getByRole("grid", { name: "December 9999" })).toBeVisible();
    expect(chosenDays()).toEqual(["9999-12-31"]);
    expect(dayButton(NEXT)).toHaveAttribute("aria-disabled", "true");

    act(() => dayButton("Friday, December 31, 9999").focus());
    await user.keyboard("{PageDown}");

    expect(screen.getByRole("grid", { name: "December 9999" })).toBeVisible();
  });
});
