import { describe, expect, it, vi } from "vitest";

vi.mock("@/generated/prisma/client", () => ({
  Prisma: {
    ContractScalarFieldEnum: {
      id: "id",
      organizationId: "organizationId",
      archivedAt: "archivedAt",
      archivedById: "archivedById",
      archiveReason: "archiveReason",
    },
    InvoiceScalarFieldEnum: {
      id: "id",
      organizationId: "organizationId",
      archivedAt: "archivedAt",
      archivedById: "archivedById",
    },
  },
}));

import { defineArchive } from "../define-archive";

function define(model: string, reason?: string) {
  return defineArchive({
    key: "contracts.contract",
    model: model as never,
    reason: reason as never,
  });
}

describe("defineArchive and the column archiveReason", () => {
  it.each(["required", "optional"])(
    "allows a reason that is %s when the model has the column",
    (reason) => {
      expect(define("Contract", reason)).toEqual({
        key: "contracts.contract",
        model: "Contract",
        reason,
      });
    },
  );

  it("refuses a reason when only another model has the column", () => {
    expect(() => define("Invoice", "optional")).toThrow(
      new Error(
        "archive contracts.contract: reason needs a nullable text column archiveReason on Invoice",
      ),
    );
  });

  it("refuses a reason when the client has no such model", () => {
    expect(() => define("Offer", "optional")).toThrow(
      new Error(
        "archive contracts.contract: reason needs a nullable text column archiveReason on Offer",
      ),
    );
  });

  it.each(["Contract", "Invoice"])(
    "does not look for the column on %s when the archive has no reason",
    (model) => {
      expect(define(model)).toMatchObject({ model });
    },
  );
});
