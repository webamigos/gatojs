import { describe, expect, it } from "vitest";
import { defineNumbering } from "../../define-numbering";
import { periodOf } from "../period";

const target = {
  model: "OrganizationModuleSetup",
  field: "moduleKey",
} as const;

const monthly = defineNumbering({
  ...target,
  key: "periods.monthly",
  format: "{n}/{MM}/{YYYY}",
  reset: "monthly",
});

const yearly = defineNumbering({
  ...target,
  key: "periods.yearly",
  format: "{n}/{YYYY}",
  reset: "yearly",
});

const yearlyFromJanuary = defineNumbering({
  ...target,
  key: "periods.yearly-from-january",
  format: "{n}/{FY}",
  reset: "yearly",
  yearStartsIn: 1,
});

const yearlyFromApril = defineNumbering({
  ...target,
  key: "periods.yearly-from-april",
  format: "APR/{n}/{FY}",
  reset: "yearly",
  yearStartsIn: 4,
});

const yearlyFromDecember = defineNumbering({
  ...target,
  key: "periods.yearly-from-december",
  format: "{n}/{FYE}",
  reset: "yearly",
  yearStartsIn: 12,
});

const never = defineNumbering({
  ...target,
  key: "periods.never",
  format: "{n}",
  reset: "never",
});

describe("periodOf", () => {
  it("names the month, the year, the fiscal year or the whole time", () => {
    expect(periodOf(monthly, "2027-01-31")).toBe("2027-01");
    expect(periodOf(yearly, "2027-01-31")).toBe("2027");
    expect(periodOf(yearlyFromJanuary, "2027-01-31")).toBe("2027");
    expect(periodOf(yearlyFromApril, "2027-01-31")).toBe("FY2026");
    expect(periodOf(never, "2027-01-31")).toBe("all");
  });

  it("starts a fiscal year on the first day of its first month", () => {
    expect(periodOf(yearlyFromApril, "2027-03-31")).toBe("FY2026");
    expect(periodOf(yearlyFromApril, "2027-04-01")).toBe("FY2027");
    expect(periodOf(yearlyFromDecember, "2027-11-30")).toBe("FY2026");
    expect(periodOf(yearlyFromDecember, "2027-12-01")).toBe("FY2027");
  });

  it("writes a year before 1000 with four digits", () => {
    expect(periodOf(yearly, "0150-06-15")).toBe("0150");
    expect(periodOf(yearlyFromApril, "0150-01-31")).toBe("FY0149");
  });

  it("names the day that is not in the calendar", () => {
    expect(() => periodOf(monthly, "2027-02-30")).toThrow(
      new RangeError("Invalid calendar day: 2027-02-30"),
    );
  });

  it.each(["2027-02-30", "31.01.2027"])(
    "refuses the day %j, also when the counter never resets",
    (day) => {
      expect(() => periodOf(monthly, day)).toThrow(RangeError);
      expect(() => periodOf(never, day)).toThrow(RangeError);
    },
  );
});
