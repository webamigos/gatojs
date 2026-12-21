// @vitest-environment node
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import pl from "../messages/pl.json";

const rejectionTexts: Record<string, Record<string, string>> = {
  en: en.events.rejected,
  pl: pl.events.rejected,
};

describe("dev console text of a scope-mismatch rejection", () => {
  it.each(["en", "pl"])("exists in %s", (locale) => {
    expect(rejectionTexts[locale]["scope-mismatch"]).toEqual(
      expect.stringMatching(/\S/),
    );
  });

  it("is translated, not copied", () => {
    expect(rejectionTexts.pl["scope-mismatch"]).not.toBe(
      rejectionTexts.en["scope-mismatch"],
    );
  });
});
