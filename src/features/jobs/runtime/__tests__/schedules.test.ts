import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { CronExpressionParser } from "cron-parser";
import { isFiveFieldCron } from "@/shared/lib/jobs";
import { planScheduleChanges } from "../schedules";

const FIELD_BOUNDS: readonly (readonly [number, number])[] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

function itemArbitrary([min, max]: readonly [number, number]) {
  const value = fc.integer({ min, max }).map(String);
  const range = fc
    .tuple(fc.integer({ min, max }), fc.integer({ min, max }))
    .map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`);
  const base = fc.oneof(fc.constant("*"), value, range);
  const step = fc.option(
    fc.integer({ min: 1, max }).map((s) => `/${s}`),
    { nil: "" },
  );
  return fc.tuple(base, step).map(([item, suffix]) => `${item}${suffix}`);
}

function fieldArbitrary(bounds: readonly [number, number]) {
  return fc
    .array(itemArbitrary(bounds), { minLength: 1, maxLength: 3 })
    .map((items) => items.join(","));
}

const fiveFieldCron = fc
  .tuple(
    fieldArbitrary(FIELD_BOUNDS[0]),
    fieldArbitrary(FIELD_BOUNDS[1]),
    fieldArbitrary(FIELD_BOUNDS[2]),
    fieldArbitrary(FIELD_BOUNDS[3]),
    fieldArbitrary(FIELD_BOUNDS[4]),
  )
  .map((fields) => fields.join(" "));

const scheduleId = fc.stringMatching(/^[a-z]{1,6}\.[a-z]{1,6}-[a-z]{1,6}$/);
const scheduleIds = fc.uniqueArray(scheduleId, { maxLength: 8 });

function bullmqAccepts(expression: string): boolean {
  try {
    CronExpressionParser.parse(expression, { tz: "UTC" }).next();
    return true;
  } catch {
    return false;
  }
}

describe("planScheduleChanges", () => {
  it("upserts the effective schedule and removes the one that is gone", () => {
    expect(
      planScheduleChanges(
        ["audit-logs.prune-daily", "old.gone"],
        ["audit-logs.prune-daily"],
      ),
    ).toEqual({ upsert: ["audit-logs.prune-daily"], remove: ["old.gone"] });
  });

  it("upserts everything and removes nothing when nothing exists yet", () => {
    expect(planScheduleChanges([], ["a.one", "b.two"])).toEqual({
      upsert: ["a.one", "b.two"],
      remove: [],
    });
  });

  it("removes everything and upserts nothing when no schedule is effective", () => {
    expect(planScheduleChanges(["a.one", "b.two"], [])).toEqual({
      upsert: [],
      remove: ["a.one", "b.two"],
    });
  });

  it("returns empty changes for empty input", () => {
    expect(planScheduleChanges([], [])).toEqual({ upsert: [], remove: [] });
  });

  it("keeps an unchanged schedule in the upsert set so a changed timezone or cron is applied", () => {
    expect(planScheduleChanges(["a.one"], ["a.one"])).toEqual({
      upsert: ["a.one"],
      remove: [],
    });
  });

  it("does not remove an existing schedule that is still effective", () => {
    expect(
      planScheduleChanges(["keep.me", "drop.me"], ["keep.me", "new.one"]),
    ).toEqual({ upsert: ["keep.me", "new.one"], remove: ["drop.me"] });
  });

  test.prop([scheduleIds, scheduleIds])(
    "upsert equals the effective ids and remove equals existing ids that are not effective",
    (existing, effective) => {
      const plan = planScheduleChanges(existing, effective);
      expect([...plan.upsert].sort()).toEqual([...effective].sort());
      expect(plan.remove.every((id) => existing.includes(id))).toBe(true);
      expect(plan.remove.some((id) => effective.includes(id))).toBe(false);
      expect(
        existing.filter(
          (id) => !effective.includes(id) && !plan.remove.includes(id),
        ),
      ).toEqual([]);
    },
  );
});

describe("BullMQ cron parser vs isFiveFieldCron", () => {
  it.each(["0 3 * * *", "*/15 * * * *", "59 23 31 12 7", "0-30/5 * * * 1-5"])(
    "BullMQ accepts the cron %s",
    (expression) => {
      expect(isFiveFieldCron(expression)).toBe(true);
      expect(bullmqAccepts(expression)).toBe(true);
    },
  );

  test.prop([fiveFieldCron], { numRuns: 500 })(
    "BullMQ's parser accepts every cron isFiveFieldCron accepts",
    (expression) => {
      if (isFiveFieldCron(expression)) {
        expect(bullmqAccepts(expression)).toBe(true);
      }
    },
  );

  it.each(["0-0 *,* * 1-1 0-0", "0 0 31 2 *", "* * * * 0,7"])(
    "isFiveFieldCron rejects %j, which BullMQ rejects too",
    (expression) => {
      expect(bullmqAccepts(expression)).toBe(false);
      expect(isFiveFieldCron(expression)).toBe(false);
    },
  );
});
