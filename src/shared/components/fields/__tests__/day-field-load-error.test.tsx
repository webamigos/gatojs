import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
import { DayField } from "../day-field";

vi.mock("@/components/ui/calendar", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

function renderField(locale: "en" | "pl") {
  const onChange = vi.fn();
  function Task() {
    const [value, setValue] = useState("");
    return (
      <>
        <h1>Task</h1>
        <DayField
          aria-label="Due date"
          value={value}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      </>
    );
  }
  render(
    <TestIntlProvider
      locale={locale}
      messages={locale === "en" ? coreEn : corePl}
    >
      <TimezoneProvider timezone="Europe/Warsaw">
        <Task />
      </TimezoneProvider>
    </TestIntlProvider>,
  );
  return { user: userEvent.setup(), onChange };
}

describe("DayField: the calendar cannot be loaded", () => {
  it.each([
    [
      "en",
      "Open the calendar",
      "Calendar",
      "Connection error. Please try again.",
      "3/4/2026",
      "03/04/2026",
    ],
    [
      "pl",
      "Otwórz kalendarz",
      "Kalendarz",
      "Wystąpił błąd połączenia. Spróbuj ponownie.",
      "4.3.2026",
      "04.03.2026",
    ],
  ] as const)(
    "says so in %s, and the page and typing still work",
    async (locale, open, title, message, typed, shown) => {
      const { user, onChange } = renderField(locale);
      const button = screen.getByRole("button", { name: open });

      await user.click(button);

      const popup = within(await screen.findByRole("dialog", { name: title }));
      expect(await popup.findByRole("alert")).toHaveTextContent(message);
      expect(popup.queryByRole("grid")).toBeNull();
      expect(screen.getByText("Task")).toBeVisible();

      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await expectFocusToSettleOn(() => button);

      const field = screen.getByRole("textbox", { name: "Due date" });
      await user.type(field, typed);
      await user.tab();

      expect(onChange.mock.calls).toEqual([["2026-03-04"]]);
      expect(field).toHaveValue(shown);
    },
  );
});
