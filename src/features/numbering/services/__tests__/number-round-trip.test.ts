import { fc, test } from "@fast-check/vitest";
import { describe, expect } from "vitest";
import { defineNumbering } from "../../define-numbering";
import { parseNumber, renderNumber } from "../number-format";
import { periodOf } from "../period";

const target = {
  model: "OrganizationModuleSetup",
  field: "moduleKey",
} as const;

const monthly = ["REQ/{n}/{MM}/{YYYY}", "{n}{MM}{YY}", "0{YYYY}{n:4}{MM}1"].map(
  (format, index) =>
    defineNumbering({
      ...target,
      key: `round-trip.monthly-${index}`,
      format,
      reset: "monthly",
    }),
);

const yearly = ["R{YY}-{n:3}", "{n}{MM}{YYYY}", "{FYE}{n}{FY}"].map(
  (format, index) =>
    defineNumbering({
      ...target,
      key: `round-trip.yearly-${index}`,
      format,
      reset: "yearly",
    }),
);

const fromApril = [
  "INV/{n}/{FY}",
  "{n}{FYE}",
  "{n:2}{FY}{MM}",
  "{YYYY}{n}{FY}",
  "{n}{FYE}{YY}",
].map((format, index) =>
  defineNumbering({
    ...target,
    key: `round-trip.from-april-${index}`,
    format,
    reset: "yearly",
    yearStartsIn: 4,
  }),
);

const never = ["{n}", "7{n:9}7"].map((format, index) =>
  defineNumbering({
    ...target,
    key: `round-trip.never-${index}`,
    format,
    reset: "never",
  }),
);

const values = fc.oneof(
  fc.integer({ min: 1, max: 999_999_999 }),
  fc.integer({ min: 1, max: 120 }),
);

const calendarDays = fc
  .date({
    min: new Date("2000-01-01T00:00:00Z"),
    max: new Date("2099-12-31T23:59:59Z"),
    noInvalidDate: true,
  })
  .map((date) => date.toISOString().slice(0, 10));

const aprilYearDays = fc
  .integer({ min: 2000, max: 2098 })
  .chain((startYear) =>
    fc
      .constantFrom(
        `${startYear}-04-01`,
        `${startYear}-08-15`,
        `${startYear}-12-31`,
        `${startYear + 1}-01-01`,
        `${startYear + 1}-02-28`,
        `${startYear + 1}-03-31`,
      )
      .map((day) => ({ day, period: `FY${startYear}` })),
  );

const documents = fc.oneof(
  fc.record({
    numbering: fc.constantFrom(...monthly),
    date: calendarDays.map((day) => ({ day, period: day.slice(0, 7) })),
  }),
  fc.record({
    numbering: fc.constantFrom(...yearly),
    date: calendarDays.map((day) => ({ day, period: day.slice(0, 4) })),
  }),
  fc.record({ numbering: fc.constantFrom(...fromApril), date: aprilYearDays }),
  fc.record({
    numbering: fc.constantFrom(...never),
    date: calendarDays.map((day) => ({ day, period: "all" })),
  }),
);

const pairsInOneNumbering = documents.chain(({ numbering, date }) =>
  fc.record({
    numbering: fc.constant(numbering),
    first: fc.record({ value: values, day: fc.constant(date.day) }),
    second: fc.record({
      value: values,
      day: fc.oneof(fc.constant(date.day), calendarDays),
    }),
  }),
);

describe("written numbers", () => {
  test.prop([documents, values], { numRuns: 1000 })(
    "are read back with the same value and period",
    ({ numbering, date }, value) => {
      expect(
        parseNumber(
          numbering,
          renderNumber(numbering, { value, day: date.day }),
        ),
      ).toEqual({ value, period: date.period });
    },
  );

  test.prop([pairsInOneNumbering, fc.boolean()], { numRuns: 1000 })(
    "differ when the value or the period differs",
    ({ numbering, first, second }, sameValue) => {
      const other = sameValue ? { ...second, value: first.value } : second;
      fc.pre(
        first.value !== other.value ||
          periodOf(numbering, first.day) !== periodOf(numbering, other.day),
      );

      expect(renderNumber(numbering, first)).not.toBe(
        renderNumber(numbering, other),
      );
    },
  );
});
