// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ArchiveFilterError } from "../archive-filter-error";
import { anyArchiveState, archivedOnly } from "../archive-state";

describe("what a query can say about archived rows", () => {
  it("archivedOnly asks for rows with an archive date", () => {
    expect(archivedOnly).toStrictEqual({ not: null });
  });

  it("anyArchiveState is a filter without a condition", () => {
    expect(anyArchiveState).toStrictEqual({});
  });
});

describe("ArchiveFilterError", () => {
  it("names the model and the operation and says what to write", () => {
    const error = new ArchiveFilterError("Invoice", "upsert");

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("ArchiveFilterError");
    expect(error.model).toBe("Invoice");
    expect(error.operation).toBe("upsert");
    expect(error.message).toBe(
      "Invoice.upsert does not say what to do with archived rows. Add archivedAt to its where: null, archivedOnly or anyArchiveState.",
    );
  });
});
