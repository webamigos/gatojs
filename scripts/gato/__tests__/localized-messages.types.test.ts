// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Locale } from "../../../src/i18n/config";
import {
  pickMessages,
  type LocalizedMessages,
} from "../../../src/shared/lib/mail/define-email";

interface Strings {
  s: string;
}

const both: LocalizedMessages<Strings> = { en: { s: "a" }, pl: { s: "b" } };

describe("LocalizedMessages in this repository, whose languages are pl and en", () => {
  it("accept a map with both languages", () => {
    expect(pickMessages(both, "pl")).toEqual({ s: "b" });
    expect(pickMessages(both, "en")).toEqual({ s: "a" });
  });

  it("refuse a map with one of the two languages", () => {
    // @ts-expect-error pl is required
    const onlyEnglish: LocalizedMessages<Strings> = { en: { s: "a" } };
    // @ts-expect-error en is required
    const onlyPolish: LocalizedMessages<Strings> = { pl: { s: "b" } };

    expect([onlyEnglish, onlyPolish]).toHaveLength(2);
  });

  it("refuse a language that the repository does not have", () => {
    const localized: LocalizedMessages<Strings> = {
      en: { s: "a" },
      pl: { s: "b" },
      // @ts-expect-error not-a-locale is not a ProjectLocale
      "not-a-locale": { s: "c" },
    };

    expect(localized).toHaveProperty("pl");
  });

  it("give a text for the request locale without a check for undefined", () => {
    const textOf = (
      messages: LocalizedMessages<Strings>,
      locale: Locale,
    ): string => messages[locale].s;

    expect(textOf(both, "pl")).toBe("b");
  });
});
