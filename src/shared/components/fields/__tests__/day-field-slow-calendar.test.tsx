import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coreEn from "@/app/messages/en.json";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { expectFocusToSettleOn, focusLikeABrowser } from "@/test/browser-focus";
import { TestIntlProvider } from "@/test/intl";
import { DayField } from "../day-field";

const { download } = vi.hoisted(() => ({
  download: Promise.withResolvers<void>(),
}));

vi.mock("@/components/ui/calendar", async (importOriginal) => {
  await download.promise;
  return importOriginal();
});

let stopFocusing: () => void;

beforeEach(() => {
  stopFocusing = focusLikeABrowser();
});

afterEach(() => {
  stopFocusing();
});

describe("DayField: the calendar loads slowly", () => {
  it("keeps the focus on the button until it can go to the chosen day", async () => {
    const user = userEvent.setup();
    render(
      <TestIntlProvider locale="en" messages={coreEn}>
        <TimezoneProvider timezone="Europe/Warsaw">
          <DayField
            aria-label="Due date"
            value="2026-03-04"
            onChange={() => {}}
          />
        </TimezoneProvider>
      </TestIntlProvider>,
    );
    const button = screen.getByRole("button", { name: "Open the calendar" });

    await user.click(button);

    expect(
      await screen.findByRole("dialog", { name: "Calendar" }),
    ).toBeVisible();
    await expectFocusToSettleOn(() => button);
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();

    await act(async () => download.resolve());

    expect(
      await screen.findByRole("grid", { name: "March 2026" }),
    ).toBeVisible();
    await expectFocusToSettleOn(() =>
      screen.getByRole("button", { name: "Wednesday, March 4, 2026" }),
    );
  });
});
