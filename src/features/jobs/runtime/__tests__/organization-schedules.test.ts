// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { fc, test } from "@fast-check/vitest";

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

import { latestDueSlot } from "../organization-schedules";

const WEEKDAY_MORNING = "0 8 * * 1-5";
const MINUTE_MS = 60_000;

function dueIso(
  cron: string,
  zone: string,
  lastSlotAt: string | null,
  now: string,
): string | null {
  const slot = latestDueSlot(
    cron,
    zone,
    lastSlotAt === null ? null : new Date(lastSlotAt),
    new Date(now),
  );
  return slot === null ? null : slot.toISOString();
}

function slotsFiredEveryMinute(
  cron: string,
  zone: string,
  lastSlotAt: string,
  from: string,
  to: string,
): string[] {
  const fired: string[] = [];
  let last = new Date(lastSlotAt);
  for (
    let tick = new Date(from).getTime();
    tick <= new Date(to).getTime();
    tick += MINUTE_MS
  ) {
    const slot = latestDueSlot(cron, zone, last, new Date(tick));
    if (slot !== null) {
      fired.push(slot.toISOString());
      last = slot;
    }
  }
  return fired;
}

describe("latestDueSlot weekday schedule in Europe/Warsaw", () => {
  it("returns Monday 08:00 Warsaw as 07:00Z once it has passed", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        "2026-11-27T07:00:00.000Z",
        "2026-11-30T07:00:30.000Z",
      ),
    ).toBe("2026-11-30T07:00:00.000Z");
  });

  it("returns nothing one minute before the slot", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        "2026-11-27T07:00:00.000Z",
        "2026-11-30T06:59:00.000Z",
      ),
    ).toBeNull();
  });

  it("returns nothing on Saturday", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        "2026-11-27T07:00:00.000Z",
        "2026-11-28T07:30:00.000Z",
      ),
    ).toBeNull();
  });

  it("returns nothing on Sunday", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        "2026-11-27T07:00:00.000Z",
        "2026-11-29T07:30:00.000Z",
      ),
    ).toBeNull();
  });

  it("returns nothing when the slot equals lastSlotAt", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        "2026-11-30T07:00:00.000Z",
        "2026-11-30T07:00:30.000Z",
      ),
    ).toBeNull();
  });
});

describe("latestDueSlot uses the given zone", () => {
  it("fires 08:00 in Warsaw at 07:00Z and not yet in New York", () => {
    const now = "2026-11-30T07:00:30.000Z";
    const lastSlotAt = "2026-11-27T00:00:00.000Z";

    expect(dueIso(WEEKDAY_MORNING, "Europe/Warsaw", lastSlotAt, now)).toBe(
      "2026-11-30T07:00:00.000Z",
    );
    expect(
      dueIso(WEEKDAY_MORNING, "America/New_York", lastSlotAt, now),
    ).toBeNull();
  });

  it("fires 08:00 in New York at 13:00Z and no longer in Warsaw", () => {
    const now = "2026-11-30T13:00:30.000Z";
    const lastSlotAt = "2026-11-30T07:00:00.000Z";

    expect(dueIso(WEEKDAY_MORNING, "America/New_York", lastSlotAt, now)).toBe(
      "2026-11-30T13:00:00.000Z",
    );
    expect(
      dueIso(WEEKDAY_MORNING, "Europe/Warsaw", lastSlotAt, now),
    ).toBeNull();
  });

  it("fires 08:00 in Tokyo at 23:00Z of the previous UTC day", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Asia/Tokyo",
        "2026-11-26T23:00:00.000Z",
        "2026-11-29T23:00:30.000Z",
      ),
    ).toBe("2026-11-29T23:00:00.000Z");
  });
});

describe("latestDueSlot lookback bound", () => {
  it("returns a slot 1 h 59 min 59 s old", () => {
    expect(
      dueIso(
        "0 8 * * *",
        "UTC",
        "2026-11-29T08:00:00.000Z",
        "2026-11-30T09:59:59.000Z",
      ),
    ).toBe("2026-11-30T08:00:00.000Z");
  });

  it("returns nothing for a slot 2 h 0 min 1 s old", () => {
    expect(
      dueIso(
        "0 8 * * *",
        "UTC",
        "2026-11-29T08:00:00.000Z",
        "2026-11-30T10:00:01.000Z",
      ),
    ).toBeNull();
  });

  it("returns nothing after a day of downtime", () => {
    expect(
      dueIso(
        "0 8 * * *",
        "UTC",
        "2026-11-27T08:00:00.000Z",
        "2026-11-30T12:00:00.000Z",
      ),
    ).toBeNull();
  });

  it("returns only the latest slot after 3 h of downtime", () => {
    expect(
      dueIso(
        "*/30 * * * *",
        "UTC",
        "2026-11-30T08:00:00.000Z",
        "2026-11-30T11:10:00.000Z",
      ),
    ).toBe("2026-11-30T11:00:00.000Z");
  });

  it("returns only the latest slot of several missed within 2 h", () => {
    expect(
      dueIso(
        "*/15 * * * *",
        "UTC",
        "2026-11-30T09:00:00.000Z",
        "2026-11-30T10:20:00.000Z",
      ),
    ).toBe("2026-11-30T10:15:00.000Z");
  });
});

describe("latestDueSlot for a schedule that never ran", () => {
  it("backfills nothing when lastSlotAt is null", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        null,
        "2026-11-30T07:00:30.000Z",
      ),
    ).toBeNull();
  });

  it("returns the first slot after the moment it was enabled", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        "2026-11-30T07:00:30.000Z",
        "2026-12-01T07:00:20.000Z",
      ),
    ).toBe("2026-12-01T07:00:00.000Z");
  });

  it("returns nothing for the slot that passed before it was enabled", () => {
    expect(
      dueIso(
        WEEKDAY_MORNING,
        "Europe/Warsaw",
        "2026-11-30T07:00:30.000Z",
        "2026-11-30T07:30:00.000Z",
      ),
    ).toBeNull();
  });
});

// WHY: these tests tick every minute across two days (~2,800 calls); a loaded CI runner
// passes the default 5 s, locally they take about 1.5 s each.
describe(
  "latestDueSlot across daylight saving time in Europe/Warsaw",
  { timeout: 30_000 },
  () => {
    it("fires no 02:30 slot on 2026-03-29 and resumes the next day", () => {
      expect(
        slotsFiredEveryMinute(
          "30 2 * * *",
          "Europe/Warsaw",
          "2026-03-28T01:30:00.000Z",
          "2026-03-28T01:31:00.000Z",
          "2026-03-30T00:30:00.000Z",
        ),
      ).toEqual(["2026-03-30T00:30:00.000Z"]);
    });

    it("fires exactly one 02:30 slot on 2026-10-25", () => {
      const fired = slotsFiredEveryMinute(
        "30 2 * * *",
        "Europe/Warsaw",
        "2026-10-24T00:30:00.000Z",
        "2026-10-24T00:31:00.000Z",
        "2026-10-26T01:29:00.000Z",
      );

      expect(fired).toHaveLength(1);
      expect([
        "2026-10-25T00:30:00.000Z",
        "2026-10-25T01:30:00.000Z",
      ]).toContain(fired[0]);
    });

    it("fires the 02:30 slot again on the day after the autumn change", () => {
      expect(
        slotsFiredEveryMinute(
          "30 2 * * *",
          "Europe/Warsaw",
          "2026-10-25T00:30:00.000Z",
          "2026-10-25T00:31:00.000Z",
          "2026-10-26T01:30:00.000Z",
        ),
      ).toEqual(["2026-10-26T01:30:00.000Z"]);
    });
  },
);

describe("latestDueSlot invariants", () => {
  const BASE = Date.parse("2026-11-30T00:00:00.000Z");

  test.prop([
    fc.integer({ min: 0, max: 60 * 24 * 30 }),
    fc.integer({ min: 0, max: 6 * 3600 }),
  ])(
    "returns a slot of */15 inside (lastSlotAt, now] and within 2 h",
    (lastMinutes, elapsedSeconds) => {
      const lastSlotAt = new Date(BASE + lastMinutes * MINUTE_MS);
      const now = new Date(lastSlotAt.getTime() + elapsedSeconds * 1000);

      const slot = latestDueSlot("*/15 * * * *", "UTC", lastSlotAt, now);

      if (slot !== null) {
        expect(slot.getTime()).toBeGreaterThan(lastSlotAt.getTime());
        expect(slot.getTime()).toBeLessThanOrEqual(now.getTime());
        expect(now.getTime() - slot.getTime()).toBeLessThanOrEqual(7_200_000);
        expect(slot.getUTCMinutes() % 15).toBe(0);
        expect(slot.getUTCSeconds()).toBe(0);
        expect(slot.getUTCMilliseconds()).toBe(0);
      }
    },
  );

  test.prop([
    fc.integer({ min: 0, max: 60 * 24 * 30 }),
    fc.integer({ min: 0, max: 59 }),
    fc.integer({ min: 1, max: 6000 }),
  ])(
    "returns the minute floor of now for every-minute cron when it is newer than lastSlotAt",
    (nowMinutes, nowSeconds, lagSeconds) => {
      const now = new Date(BASE + nowMinutes * MINUTE_MS + nowSeconds * 1000);
      const lastSlotAt = new Date(now.getTime() - lagSeconds * 1000);
      const minuteFloor = BASE + nowMinutes * MINUTE_MS;

      const slot = latestDueSlot("* * * * *", "UTC", lastSlotAt, now);

      if (minuteFloor > lastSlotAt.getTime()) {
        expect(slot?.getTime()).toBe(minuteFloor);
      } else {
        expect(slot).toBeNull();
      }
    },
  );
});
