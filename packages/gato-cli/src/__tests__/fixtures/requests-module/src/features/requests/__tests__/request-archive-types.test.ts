import { describe, expect, it } from "vitest";
import { defineArchive } from "@/shared/lib/archive/define-archive";
import { requestArchive } from "../request-archive";

describe("the archive of a request", () => {
  it("has the key of the workflow and an optional reason", () => {
    expect(requestArchive).toMatchObject({
      key: "requests.request",
      model: "Request",
      reason: "optional",
    });
  });

  it("is possible without a reason for a model without the column", () => {
    expect(
      defineArchive({ key: "requests.item", model: "RequestItem" }),
    ).toMatchObject({ key: "requests.item", model: "RequestItem" });
  });

  it("allows both rules for a model with the column", () => {
    expect(
      defineArchive({
        key: "requests.request",
        model: "Request",
        reason: "required",
      }),
    ).toMatchObject({ reason: "required" });
  });

  it("does not compile for a model without the columns or with a wrong reason", () => {
    const refused = [
      // @ts-expect-error User has no organizationId, archivedAt and archivedById
      () => defineArchive({ key: "requests.user", model: "User" }),
      // @ts-expect-error Member can never be archived
      () => defineArchive({ key: "requests.member", model: "Member" }),
      // @ts-expect-error StatusChange has an organization and no archivedAt
      () => defineArchive({ key: "requests.log", model: "StatusChange" }),
      () =>
        defineArchive({
          key: "requests.item",
          model: "RequestItem",
          // @ts-expect-error RequestItem has no column archiveReason
          reason: "optional",
        }),
      () =>
        defineArchive({
          key: "requests.request",
          model: "Request",
          // @ts-expect-error a reason is required or optional
          reason: "always",
        }),
    ];

    expect(refused).toHaveLength(5);
  });
});
