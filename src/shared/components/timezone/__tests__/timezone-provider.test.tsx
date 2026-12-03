import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.hoisted(() => {
  process.env.TZ = "Asia/Tokyo";
});

import { TimezoneProvider, useTimezone } from "../timezone-provider";

function Probe() {
  return <span data-testid="zone">{useTimezone()}</span>;
}

function InstantProbe() {
  const timeZone = useTimezone();
  return (
    <span data-testid="clock">
      {new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date("2026-03-29T01:30:00Z"))}
    </span>
  );
}

describe("TimezoneProvider", () => {
  it("exposes the zone from the provider value, not the process zone", () => {
    render(
      <TimezoneProvider timezone="America/New_York">
        <Probe />
      </TimezoneProvider>,
    );

    expect(screen.getByTestId("zone")).toHaveTextContent("America/New_York");
  });

  it("a nested provider overrides the outer zone", () => {
    render(
      <TimezoneProvider timezone="America/New_York">
        <TimezoneProvider timezone="Europe/Warsaw">
          <Probe />
        </TimezoneProvider>
      </TimezoneProvider>,
    );

    expect(screen.getByTestId("zone")).toHaveTextContent("Europe/Warsaw");
  });

  it("follows the provider value when it changes", () => {
    const { rerender } = render(
      <TimezoneProvider timezone="Europe/Warsaw">
        <InstantProbe />
      </TimezoneProvider>,
    );
    expect(screen.getByTestId("clock")).toHaveTextContent("03:30");

    rerender(
      <TimezoneProvider timezone="America/New_York">
        <InstantProbe />
      </TimezoneProvider>,
    );

    expect(screen.getByTestId("clock")).toHaveTextContent("21:30");
  });

  it("falls back to UTC, never the process zone, without a provider", () => {
    render(<Probe />);

    expect(screen.getByTestId("zone")).toHaveTextContent("UTC");
  });
});
