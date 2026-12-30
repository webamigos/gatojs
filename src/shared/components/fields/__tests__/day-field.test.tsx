import { useState, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { useTranslations } from "next-intl";
import { Controller, useForm } from "react-hook-form";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { typedDayExample } from "@/shared/lib/timezone";
import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
// WHY: the library copies the methods of Date when it loads, and a fake Date has none to copy.
import "react-day-picker";
import { DayField, type DayFieldProps } from "../day-field";

type Locale = "en" | "en-GB" | "pl";
type User = ReturnType<typeof userEvent.setup>;

const OPEN = "Open the calendar";

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
  setClock("2026-03-10T12:00:00.000Z");
});

afterEach(() => {
  stopFocusing();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function setClock(now: string): void {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
}

function Page({
  locale = "en",
  timezone = "Europe/Warsaw",
  children,
}: {
  locale?: Locale;
  timezone?: string;
  children: ReactNode;
}) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={locale === "pl" ? corePl : coreEn}
    >
      <TimezoneProvider timezone={timezone}>{children}</TimezoneProvider>
    </TestIntlProvider>
  );
}

function DueDate({
  value: initial = "",
  onChange,
  ...props
}: Partial<DayFieldProps>) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="due-date">Due date</label>
      <DayField
        id="due-date"
        name="due"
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
  props: Partial<DayFieldProps> = {},
  page: { locale?: Locale; timezone?: string } = {},
) {
  const onChange = vi.fn();
  const onSubmit = vi.fn();
  render(
    <Page {...page}>
      <form
        aria-label="Task"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(new FormData(event.currentTarget).getAll("due"));
        }}
      >
        <DueDate {...props} onChange={onChange} />
        <button type="submit">Send</button>
      </form>
    </Page>,
  );
  return { user: userEvent.setup(), onChange, onSubmit };
}

function renderLateField(initial = "", { locale }: { locale?: Locale } = {}) {
  const onChange = vi.fn();
  const tree = (value: string) => (
    <Page locale={locale}>
      <form aria-label="Task">
        <DayField
          aria-label="Due date"
          name="due"
          value={value}
          onChange={onChange}
        />
      </form>
    </Page>
  );
  const { rerender } = render(tree(initial));
  return {
    user: userEvent.setup(),
    onChange,
    pageSets: (value: string) => rerender(tree(value)),
  };
}

function field(): HTMLInputElement {
  return screen.getByRole<HTMLInputElement>("textbox", { name: "Due date" });
}

function submittedDue(): FormDataEntryValue[] {
  return new FormData(
    screen.getByRole<HTMLFormElement>("form", { name: "Task" }),
  ).getAll("due");
}

function calendarButton(name = OPEN): HTMLElement {
  return screen.getByRole("button", { name });
}

async function openCalendar(user: User, name = OPEN) {
  await user.click(calendarButton(name));
  await screen.findByRole("grid");
  return within(screen.getByRole("dialog"));
}

async function calendarIsClosed(): Promise<void> {
  await waitFor(() => expect(screen.queryByRole("grid")).toBeNull());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

function chosenDays(): (string | null)[] {
  return screen
    .getAllByRole("gridcell")
    .filter((cell) => cell.getAttribute("aria-selected") === "true")
    .map((cell) => cell.getAttribute("data-day"));
}

function todayNames(): (string | null)[] {
  return screen
    .getAllByRole("button")
    .filter((button) => button.getAttribute("aria-current") === "date")
    .map((button) => button.getAttribute("aria-label"));
}

describe("DayField: the value", () => {
  it.each([
    ["en", "03/04/2026"],
    ["pl", "04.03.2026"],
  ] as const)(
    "shows in %s the day as %s and gives the form the day itself",
    (locale, shown) => {
      renderField({ value: "2026-03-04" }, { locale });

      expect(field()).toHaveValue(shown);
      expect(field()).toHaveAttribute("type", "text");
      expect(submittedDue()).toEqual(["2026-03-04"]);
    },
  );

  it.each([
    ["en", "03/04/2026"],
    ["pl", "04.03.2026"],
  ] as const)("is in the HTML of the server in %s as %s", (locale, shown) => {
    const page = document.createElement("div");
    page.innerHTML = renderToString(
      <Page locale={locale}>
        <DueDate value="2026-03-04" />
      </Page>,
    );

    expect(
      within(page).getByRole("textbox", { name: "Due date" }),
    ).toHaveAttribute("value", shown);
  });

  it("without a name gives the form nothing", () => {
    renderField({ value: "2026-03-04", name: undefined });

    expect(
      Array.from(
        new FormData(
          screen.getByRole<HTMLFormElement>("form", { name: "Task" }),
        ).values(),
      ),
    ).toEqual([]);
  });
});

describe("DayField: typing", () => {
  it("gives the day only after the person leaves the field, and only once", async () => {
    const calls: string[] = [];
    const { user, onChange } = renderField(
      { onBlur: () => calls.push("left") },
      { locale: "pl" },
    );
    onChange.mockImplementation((day: string) => calls.push(day));

    await user.type(field(), "4.3.2026");
    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("4.3.2026");

    await user.tab();
    expect(calls).toEqual(["2026-03-04", "left"]);
    expect(field()).toHaveValue("04.03.2026");
    expect(submittedDue()).toEqual(["2026-03-04"]);

    await user.click(field());
    await user.tab();
    expect(onChange.mock.calls).toEqual([["2026-03-04"]]);
    expect(calls).toEqual(["2026-03-04", "left", "left"]);
  });

  it("gives the day on Enter and sends the form once with that day", async () => {
    const { user, onChange, onSubmit } = renderField({}, { locale: "pl" });

    await user.type(field(), "4.3.2026");
    await user.keyboard("{Enter}");

    expect(onChange.mock.calls).toEqual([["2026-03-04"]]);
    expect(onSubmit.mock.calls).toEqual([[["2026-03-04"]]]);
    expect(field()).toHaveValue("04.03.2026");

    await user.tab();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("sends the form on Enter also when nothing was typed", async () => {
    const { user, onChange, onSubmit } = renderField({ value: "2026-03-04" });

    await user.click(field());
    await user.keyboard("{Enter}");

    expect(onSubmit.mock.calls).toEqual([[["2026-03-04"]]]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "2026-03-04", "2026-03-04", "03/04/2026"],
    ["en", "3/4/2026", "2026-03-04", "03/04/2026"],
    ["en-GB", "3/4/2026", "2026-04-03", "03/04/2026"],
  ] as const)(
    "in %s reads %s as %s and shows %s",
    async (locale, text, day, shown) => {
      const { user, onChange } = renderField({}, { locale });

      await user.type(field(), text);
      await user.tab();

      expect(onChange.mock.calls).toEqual([[day]]);
      expect(field()).toHaveValue(shown);
    },
  );

  it.each(["4.3.26", "31.02.2026"])(
    "gives %s back unchanged, because it is not a day",
    async (text) => {
      const { user, onChange } = renderField({}, { locale: "pl" });

      await user.type(field(), text);
      await user.tab();

      expect(onChange.mock.calls).toEqual([[text]]);
      expect(field()).toHaveValue(text);
      expect(submittedDue()).toEqual([text]);
    },
  );

  it.each([
    ["en", "Enter a date such as 12/31/2026"],
    ["pl", "Wpisz datę, na przykład 31.12.2026"],
  ] as const)(
    "lets the page say in %s what a date looks like: %s",
    async (locale, message) => {
      function CheckedDate() {
        const t = useTranslations("common");
        const [value, setValue] = useState("");
        const isWrong =
          value !== "" && !calendarDaySchema.safeParse(value).success;
        return (
          <>
            <DayField
              aria-label="Due date"
              value={value}
              onChange={setValue}
              aria-invalid={isWrong}
              aria-describedby="due-error"
            />
            <p id="due-error">
              {isWrong &&
                t("day-invalid", {
                  example: typedDayExample("2026-03-10", locale),
                })}
            </p>
          </>
        );
      }
      const user = userEvent.setup();
      render(
        <Page locale={locale}>
          <CheckedDate />
        </Page>,
      );

      await user.type(field(), "4.3.26");
      expect(field()).toHaveAccessibleDescription("");
      await user.tab();

      expect(field()).toHaveAccessibleDescription(message);
      expect(field()).toBeInvalid();
      expect(field()).toHaveValue("4.3.26");
    },
  );

  it("gives an empty text once when the whole text is deleted", async () => {
    const { user, onChange } = renderField({ value: "2026-03-04" });

    await user.clear(field());
    expect(onChange).not.toHaveBeenCalled();
    await user.tab();

    expect(onChange.mock.calls).toEqual([[""]]);
    expect(field()).toHaveValue("");
    expect(submittedDue()).toEqual([""]);
  });

  it("forgets spaces typed in an empty field", async () => {
    const { user, onChange } = renderField();

    await user.type(field(), "   ");
    await user.tab();

    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("");
    expect(submittedDue()).toEqual([""]);
  });

  it("gives a day outside of the first and last day, because only the page refuses it", async () => {
    const { user, onChange } = renderField({
      min: "2026-03-01",
      max: "2026-03-10",
    });

    await user.type(field(), "3/20/2026");
    await user.tab();
    await user.clear(field());
    await user.type(field(), "2/20/2026");
    await user.tab();

    expect(onChange.mock.calls).toEqual([["2026-03-20"], ["2026-02-20"]]);
  });
});

describe("DayField: a value that the page changes", () => {
  it("shows the given day before the page gives it back, and does not give it twice", async () => {
    const { user, onChange, pageSets } = renderLateField();

    await user.type(field(), "3/4/2026");
    await user.tab();
    expect(onChange.mock.calls).toEqual([["2026-03-04"]]);
    expect(field()).toHaveValue("03/04/2026");
    expect(submittedDue()).toEqual(["2026-03-04"]);

    await user.click(field());
    await user.tab();
    pageSets("2026-03-04");
    await user.click(field());
    await user.tab();

    expect(field()).toHaveValue("03/04/2026");
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("keeps the letters typed before the late value comes", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.type(field(), "3/4/2026");
    await user.tab();

    await user.clear(field());
    await user.type(field(), "x");
    pageSets("2026-03-04");

    expect(field()).toHaveValue("x");
    expect(onChange.mock.calls).toEqual([["2026-03-04"]]);
  });

  it("shows another value from the page also while the person types", async () => {
    const { user, onChange, pageSets } = renderLateField();
    await user.type(field(), "3/4");

    pageSets("2026-05-06");

    expect(field()).toHaveValue("05/06/2026");
    expect(submittedDue()).toEqual(["2026-05-06"]);
    await user.tab();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("becomes empty when the page clears it", () => {
    const { onChange, pageSets } = renderLateField("2026-03-04");

    pageSets("");

    expect(field()).toHaveValue("");
    expect(submittedDue()).toEqual([""]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("opens the calendar on the given day before the page gives it back", async () => {
    const { user } = renderLateField();
    await user.type(field(), "7/4/2027");

    const calendar = await openCalendar(user);

    expect(calendar.getByRole("grid", { name: "July 2027" })).toBeVisible();
    expect(chosenDays()).toEqual(["2027-07-04"]);
  });
});

describe("DayField: the input", () => {
  it("does not offer texts that the browser remembers", () => {
    renderField();

    expect(field()).toHaveAttribute("autocomplete", "off");
  });

  it("has the id, the name, the marks and the description that the page gives", () => {
    const ref = vi.fn();
    render(
      <Page>
        <p id="due-help">Working days only</p>
        <DayField
          id="due-date"
          ref={ref}
          value=""
          onChange={() => {}}
          aria-label="Due date"
          aria-required
          aria-invalid
          aria-describedby="due-help"
        />
      </Page>,
    );

    expect(field()).toHaveAttribute("id", "due-date");
    expect(field()).toBeRequired();
    expect(field()).toBeInvalid();
    expect(field()).toHaveAccessibleDescription("Working days only");
    expect(ref.mock.calls[0]?.[0]).toBe(field());
  });

  it("gets the focus when a required empty field is sent", async () => {
    const onValid = vi.fn();
    function RequiredDate() {
      const { control, handleSubmit } = useForm({ defaultValues: { due: "" } });
      return (
        <form onSubmit={handleSubmit(onValid)}>
          <Controller
            control={control}
            name="due"
            rules={{ required: true }}
            render={({ field: { ref, value, onChange, onBlur } }) => (
              <DayField
                aria-label="Due date"
                ref={ref}
                value={value}
                onChange={onChange}
                onBlur={onBlur}
              />
            )}
          />
          <button type="submit">Send</button>
        </form>
      );
    }
    const user = userEvent.setup();
    render(
      <Page>
        <RequiredDate />
      </Page>,
    );

    await user.click(screen.getByRole("button", { name: "Send" }));

    await expectFocusToSettleOn(field);
    expect(onValid).not.toHaveBeenCalled();
  });
});

describe("DayField: opening the calendar", () => {
  it.each([
    [
      "en",
      "Open the calendar",
      "Calendar",
      "Previous month",
      "Next month",
      "Wednesday, March 4, 2026",
    ],
    [
      "pl",
      "Otwórz kalendarz",
      "Kalendarz",
      "Poprzedni miesiąc",
      "Następny miesiąc",
      "środa, 4 marca 2026",
    ],
  ] as const)(
    "in %s only the button %s opens %s, and the focus goes to the chosen day",
    async (locale, open, title, previous, next, chosen) => {
      const { user, onChange } = renderField(
        { value: "2026-03-04" },
        { locale },
      );

      await user.click(field());
      expect(field()).toHaveFocus();
      expect(screen.queryByRole("dialog")).toBeNull();
      await user.tab();
      const button = calendarButton(open);
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute("aria-haspopup", "dialog");
      expect(button).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("dialog")).toBeNull();

      await user.keyboard("{Enter}");

      const calendar = within(
        await screen.findByRole("dialog", { name: title }),
      );
      expect(button).toHaveAttribute("aria-expanded", "true");
      await calendar.findByRole("grid");
      expect(calendar.getByRole("button", { name: previous })).toBeVisible();
      expect(calendar.getByRole("button", { name: next })).toBeVisible();
      await expectFocusToSettleOn(() =>
        calendar.getByRole("button", { name: chosen }),
      );
      expect(onChange).not.toHaveBeenCalled();
    },
  );

  it("gives a typed day first and shows its month with that day chosen", async () => {
    const { user, onChange } = renderField({}, { locale: "pl" });
    await user.type(field(), "4.3.2026");

    await user.click(calendarButton("Otwórz kalendarz"));
    expect(onChange.mock.calls).toEqual([["2026-03-04"]]);

    expect(
      await screen.findByRole("grid", { name: "marzec 2026" }),
    ).toBeVisible();
    expect(chosenDays()).toEqual(["2026-03-04"]);
  });

  it("shows the month of the typed day and not the month of today", async () => {
    const { user } = renderField();
    await user.type(field(), "7/4/2027");

    const calendar = await openCalendar(user);

    expect(calendar.getByRole("grid", { name: "July 2027" })).toBeVisible();
    expect(chosenDays()).toEqual(["2027-07-04"]);
  });

  it("shows the month of today for a text that is not a day, and keeps the text", async () => {
    const { user, onChange } = renderField({}, { locale: "pl" });
    await user.type(field(), "4.3.26");

    const calendar = await openCalendar(user, "Otwórz kalendarz");

    expect(calendar.getByRole("grid", { name: "marzec 2026" })).toBeVisible();
    expect(chosenDays()).toEqual([]);
    expect(field()).toHaveValue("4.3.26");
    expect(onChange.mock.calls).toEqual([["4.3.26"]]);
  });

  it.each([
    [
      "2026-03-04T12:00:00.000Z",
      "Pacific/Kiritimati",
      5,
      "America/New_York",
      "Wednesday, March 4, 2026",
    ],
    [
      "2026-03-04T23:30:00.000Z",
      "America/New_York",
      4,
      "Asia/Tokyo",
      "Thursday, March 5, 2026",
    ],
  ])(
    "at %s on a computer in %s (day %i) marks the today of an organization in %s: %s",
    async (now, computerZone, computerDate, timezone, today) => {
      vi.stubEnv("TZ", computerZone);
      setClock(now);
      expect(new Date().getDate()).toBe(computerDate);
      const { user } = renderField({}, { timezone });

      await openCalendar(user);

      expect(todayNames()).toEqual([today]);
    },
  );

  it("reads today again when the page has been open past midnight", async () => {
    const { user } = renderField({}, { timezone: "UTC" });
    setClock("2026-03-11T00:30:00.000Z");

    await openCalendar(user);

    expect(todayNames()).toEqual(["Wednesday, March 11, 2026"]);
  });

  it("disables the days before the first and after the last day", async () => {
    const { user } = renderField({
      value: "2026-03-04",
      min: "2026-03-03",
      max: "2026-03-20",
    });

    const calendar = await openCalendar(user);

    expect(
      calendar.getByRole("button", { name: "Monday, March 2, 2026" }),
    ).toBeDisabled();
    expect(
      calendar.getByRole("button", { name: "Tuesday, March 3, 2026" }),
    ).toBeEnabled();
    expect(
      calendar.getByRole("button", { name: "Friday, March 20, 2026" }),
    ).toBeEnabled();
    expect(
      calendar.getByRole("button", { name: "Saturday, March 21, 2026" }),
    ).toBeDisabled();
  });

  it.each([
    ["first", { min: "4.3.26" }],
    ["last", { max: "4.3.26" }],
  ])("disables nothing when the %s day is not a day", async (_which, limit) => {
    const { user } = renderField({ value: "2026-03-04", ...limit });

    const calendar = await openCalendar(user);

    expect(
      calendar
        .getAllByRole("button")
        .filter((button) =>
          button.matches(":disabled, [aria-disabled='true']"),
        ),
    ).toEqual([]);
  });
});

describe("DayField: choosing in the calendar", () => {
  it("Enter gives the day once, closes the calendar and does not send the form", async () => {
    const { user, onChange, onSubmit } = renderField({ value: "2026-03-04" });
    const calendar = await openCalendar(user);
    await expectFocusToSettleOn(() =>
      calendar.getByRole("button", { name: "Wednesday, March 4, 2026" }),
    );

    await user.keyboard("{ArrowRight}");
    expect(
      calendar.getByRole("button", { name: "Thursday, March 5, 2026" }),
    ).toHaveFocus();
    await user.keyboard("{Enter}");

    await calendarIsClosed();
    expect(onChange.mock.calls).toEqual([["2026-03-05"]]);
    expect(field()).toHaveValue("03/05/2026");
    expect(submittedDue()).toEqual(["2026-03-05"]);
    await expectFocusToSettleOn(calendarButton);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("the chosen day again closes the calendar and keeps the day", async () => {
    const { user, onChange } = renderField({ value: "2026-03-04" });
    const calendar = await openCalendar(user);

    await user.click(
      calendar.getByRole("button", { name: "Wednesday, March 4, 2026" }),
    );

    await calendarIsClosed();
    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("03/04/2026");
    expect(submittedDue()).toEqual(["2026-03-04"]);
  });

  it("replaces a text that is not a day", async () => {
    const { user, onChange } = renderField();
    await user.type(field(), "3/5/26");
    const calendar = await openCalendar(user);

    await user.click(
      calendar.getByRole("button", { name: "Thursday, March 5, 2026" }),
    );

    await calendarIsClosed();
    expect(onChange.mock.calls).toEqual([["3/5/26"], ["2026-03-05"]]);
    expect(field()).toHaveValue("03/05/2026");
  });

  it("Escape closes the calendar, gives nothing and puts the focus on the button", async () => {
    const { user, onChange } = renderField({ value: "2026-03-04" });
    await openCalendar(user);
    await user.keyboard("{ArrowRight}{Escape}");

    await calendarIsClosed();
    expect(onChange).not.toHaveBeenCalled();
    expect(field()).toHaveValue("03/04/2026");
    await expectFocusToSettleOn(calendarButton);
  });

  it("Escape in a dialog closes the calendar first and the dialog after it", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    function Payment() {
      const [open, setOpen] = useState(true);
      return (
        <Dialog
          open={open}
          onOpenChange={(next) => {
            onOpenChange(next);
            setOpen(next);
          }}
        >
          <DialogContent>
            <DialogTitle>Payment</DialogTitle>
            <DueDate value="2026-03-04" />
          </DialogContent>
        </Dialog>
      );
    }
    render(
      <Page>
        <Payment />
      </Page>,
    );
    await expectFocusToSettleOn(field);
    await user.click(calendarButton());
    const calendar = within(
      await screen.findByRole("dialog", { name: "Calendar" }),
    );
    await calendar.findByRole("grid");
    await expectFocusToSettleOn(() =>
      calendar.getByRole("button", { name: "Wednesday, March 4, 2026" }),
    );

    await user.keyboard("{Escape}");

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Calendar" })).toBeNull(),
    );
    await expectFocusToSettleOn(calendarButton);
    expect(screen.getByRole("dialog", { name: "Payment" })).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });
});

describe("DayField: a field that cannot be changed", () => {
  it.each([
    ["read-only", { readOnly: true }],
    ["disabled", { disabled: true }],
  ])("that becomes %s closes its open calendar", async (_state, lock) => {
    const user = userEvent.setup();
    const tree = (props: Partial<DayFieldProps>) => (
      <Page>
        <DueDate value="2026-03-04" {...props} />
      </Page>
    );
    const { rerender } = render(tree({}));
    await openCalendar(user);

    rerender(tree(lock));

    await calendarIsClosed();
  });

  it("that is read-only keeps its text, has no calendar and is still sent", async () => {
    const { user, onChange } = renderField({
      value: "2026-03-04",
      readOnly: true,
    });

    await user.type(field(), "1");
    await user.tab();

    expect(field()).toHaveAttribute("readonly");
    expect(field()).toHaveValue("03/04/2026");
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: OPEN })).toBeNull();
    expect(submittedDue()).toEqual(["2026-03-04"]);
  });

  it("that is disabled has a disabled button and is not sent", async () => {
    const { user, onChange } = renderField({
      value: "2026-03-04",
      disabled: true,
    });

    expect(field()).toBeDisabled();
    expect(calendarButton()).toBeDisabled();
    expect(submittedDue()).toEqual([]);

    act(() => calendarButton().click());
    await user.type(field(), "1");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(field()).toHaveValue("03/04/2026");
    expect(onChange).not.toHaveBeenCalled();
  });
});
