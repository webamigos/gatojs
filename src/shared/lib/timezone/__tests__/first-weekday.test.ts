import { afterEach, describe, expect, it } from "vitest";
import { firstWeekday } from "@/shared/lib/timezone";

const WEEK_INFO = "getWeekInfo";

const original = Object.getOwnPropertyDescriptor(
  Intl.Locale.prototype,
  WEEK_INFO,
);

afterEach(() => {
  if (original) {
    Object.defineProperty(Intl.Locale.prototype, WEEK_INFO, original);
  }
});

describe("firstWeekday", () => {
  it.each([
    ["en", 0],
    ["pl", 1],
    ["en-GB", 1],
    ["de", 1],
    ["pt-BR", 0],
    ["ja", 0],
    ["he", 0],
    ["ar", 6],
    ["fa", 6],
  ])("starts the week in %s on day %i, where 0 is Sunday", (locale, day) => {
    expect(firstWeekday(locale)).toBe(day);
  });

  it.each(["en", "pl"])(
    "starts the week in %s on Monday in a browser that does not know the weeks",
    (locale) => {
      expect(original).toBeDefined();
      Reflect.deleteProperty(Intl.Locale.prototype, WEEK_INFO);

      expect(firstWeekday(locale)).toBe(1);
    },
  );
});
