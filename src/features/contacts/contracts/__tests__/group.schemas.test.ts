import { describe, expect, it } from "vitest";
import { deleteGroupSchema, saveGroupSchema } from "../group.schemas";

const ID = "0190a000-0000-7000-8000-0000000000a1";

describe("a saved group", () => {
  it("has a cleaned name that keeps its letters, and an id when it exists", () => {
    expect(saveGroupSchema.parse({ name: " Wholesale " })).toStrictEqual({
      name: "Wholesale",
    });
    expect(
      saveGroupSchema.parse({ id: ID, name: "Retail", nameKey: "other" }),
    ).toStrictEqual({ id: ID, name: "Retail" });
  });

  it("has a name of 1 to 80 characters", () => {
    const accepts = (name: unknown) =>
      saveGroupSchema.safeParse({ name }).success;

    expect(accepts("x")).toBe(true);
    expect(accepts(` ${"x".repeat(80)} `)).toBe(true);
    expect(accepts("x".repeat(81))).toBe(false);
    expect(accepts("  ")).toBe(false);
    expect(accepts(null)).toBe(false);
    expect(accepts("a\u0000b")).toBe(false);
  });

  it.each(["wholesale", "", null, { not: null }])(
    "is refused with the id %j",
    (id) => {
      expect(saveGroupSchema.safeParse({ id, name: "Retail" }).success).toBe(
        false,
      );
      expect(deleteGroupSchema.safeParse({ id }).success).toBe(false);
    },
  );
});
