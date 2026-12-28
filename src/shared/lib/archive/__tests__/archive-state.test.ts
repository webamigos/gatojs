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
    expect(error.relation).toBeUndefined();
    expect(error.message).toBe(
      "Invoice.upsert does not say what to do with archived rows. Add archivedAt to its where: null, archivedOnly or anyArchiveState.",
    );
  });

  it("names the relation whose condition needs the mention", () => {
    const error = new ArchiveFilterError("Region", "deleteMany", "customers");

    expect(error.model).toBe("Region");
    expect(error.operation).toBe("deleteMany");
    expect(error.relation).toBe("customers");
    expect(error.message).toBe(
      "Region.deleteMany does not say what to do with archived rows of customers. Add archivedAt to the condition on customers: null, archivedOnly or anyArchiveState.",
    );
  });
});
