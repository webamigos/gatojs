import { afterEach, describe, expect, it } from "vitest";
import { firstWeekday } from "@/shared/lib/timezone";

const METHOD = "getWeekInfo";
const PROPERTY = "weekInfo";

const originalMethod = Object.getOwnPropertyDescriptor(
  Intl.Locale.prototype,
  METHOD,
);
const originalProperty = Object.getOwnPropertyDescriptor(
  Intl.Locale.prototype,
  PROPERTY,
);

const WEEKS = new Map([
  ["en", { firstDay: 7, weekend: [6, 7], minimalDays: 1 }],
  ["pl", { firstDay: 1, weekend: [6, 7], minimalDays: 4 }],
  ["ar", { firstDay: 6, weekend: [5, 6], minimalDays: 1 }],
]);

function weekOf(this: Intl.Locale) {
  return WEEKS.get(this.baseName);
}

function removeBoth() {
  Reflect.deleteProperty(Intl.Locale.prototype, METHOD);
  Reflect.deleteProperty(Intl.Locale.prototype, PROPERTY);
}

function leaveOnlyTheMethod() {
  removeBoth();
  Object.defineProperty(Intl.Locale.prototype, METHOD, {
    configurable: true,
    writable: true,
    value: weekOf,
  });
}

function leaveOnlyTheProperty() {
  removeBoth();
  Object.defineProperty(Intl.Locale.prototype, PROPERTY, {
    configurable: true,
    get: weekOf,
  });
}

afterEach(() => {
  removeBoth();
  if (originalMethod) {
    Object.defineProperty(Intl.Locale.prototype, METHOD, originalMethod);
  }
  if (originalProperty) {
    Object.defineProperty(Intl.Locale.prototype, PROPERTY, originalProperty);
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

  it.each([
    ["en", 0],
    ["pl", 1],
    ["ar", 6],
  ])(
    "starts the week in %s on day %i in a browser that has only the weekInfo property",
    (locale, day) => {
      leaveOnlyTheProperty();

      expect(firstWeekday(locale)).toBe(day);
    },
  );

  it.each([
    ["en", 0],
    ["pl", 1],
    ["ar", 6],
  ])(
    "starts the week in %s on day %i in a browser that has only the getWeekInfo method",
    (locale, day) => {
      leaveOnlyTheMethod();

      expect(firstWeekday(locale)).toBe(day);
    },
  );

  it.each(["en", "pl"])(
    "starts the week in %s on Monday in a browser that does not know the weeks",
    (locale) => {
      removeBoth();

      expect(METHOD in Intl.Locale.prototype).toBe(false);
      expect(PROPERTY in Intl.Locale.prototype).toBe(false);
      expect(firstWeekday(locale)).toBe(1);
    },
  );
});
