import { describe, expect, it } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { OPTIONS_LIMIT, OPTIONS_TO_READ, toOptionPage } from "../option-page";

function people(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    value: String(index + 1),
    label: `Person ${index + 1}`,
  }));
}

describe("toOptionPage", () => {
  it("shows 20 of 21 rows and says that there are more", () => {
    const page = toOptionPage(people(21));

    expect(page.options).toHaveLength(20);
    expect(page.options[0]).toEqual({ value: "1", label: "Person 1" });
    expect(page.options[19]).toEqual({ value: "20", label: "Person 20" });
    expect(page.hasMore).toBe(true);
  });

  it("shows all of 20 rows and says that there are no more", () => {
    const page = toOptionPage(people(20));

    expect(page.options).toHaveLength(20);
    expect(page.options[19]).toEqual({ value: "20", label: "Person 20" });
    expect(page.hasMore).toBe(false);
  });

  it("is an empty page without rows", () => {
    expect(toOptionPage([])).toEqual({ options: [], hasMore: false });
  });

  it("shows 20 options, and a query reads one row more", () => {
    expect(OPTIONS_LIMIT).toBe(20);
    expect(OPTIONS_TO_READ).toBe(21);
  });

  test.prop([
    fc.array(fc.record({ value: fc.string(), label: fc.string() }), {
      maxLength: 45,
    }),
  ])(
    "keeps the order, never shows more than 20 and says when a row is left out",
    (rows) => {
      const { options, hasMore } = toOptionPage(rows);

      expect(options.length).toBeLessThanOrEqual(20);
      expect(rows.slice(0, options.length)).toEqual(options);
      expect(hasMore).toBe(options.length < rows.length);
    },
  );
});
