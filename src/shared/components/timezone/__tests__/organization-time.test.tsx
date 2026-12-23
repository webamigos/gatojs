import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

import { TestIntlProvider } from "@/test/intl";
import { OrganizationTime } from "../organization-time";
import { TimezoneProvider } from "../timezone-provider";

const EARLY_MORNING_UTC = new Date("2026-12-19T02:30:00.000Z");

describe("OrganizationTime", () => {
  it.each([
    ["en", "America/New_York", /^12\/18\/26, 9:30\sPM$/],
    ["pl", "America/New_York", /^18\.12\.2026, 21:30$/],
    ["pl", "Europe/Warsaw", /^19\.12\.2026, 03:30$/],
  ])(
    "in %s shows the time in %s, not in the zone of the process",
    (locale, timezone, shown) => {
      render(
        <TestIntlProvider locale={locale} messages={{}}>
          <TimezoneProvider timezone={timezone}>
            <OrganizationTime date={EARLY_MORNING_UTC} />
          </TimezoneProvider>
        </TestIntlProvider>,
      );

      expect(screen.getByText(shown)).toBeVisible();
    },
  );
});
