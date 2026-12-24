import { describe, expect } from "vitest";
import { fc, test } from "@fast-check/vitest";
import { memberListWhere } from "../member-list-where";

const NOW = new Date("2026-06-15T12:00:00.000Z");

describe("memberListWhere", () => {
  test.prop([
    fc.option(fc.string({ minLength: 1 }), { nil: undefined }),
    fc.constantFrom(undefined, "suspended" as const),
  ])(
    "always keeps the organization as a condition of its own, outside any alternative",
    (search, status) => {
      const where = memberListWhere("org-1", { search, status }, NOW);

      expect(where).toHaveProperty("organizationId", "org-1");
      expect(where).not.toHaveProperty("OR");
    },
  );
});
