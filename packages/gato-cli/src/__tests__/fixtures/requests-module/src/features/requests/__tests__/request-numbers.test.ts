import { describe, expect, expectTypeOf, it } from "vitest";
import { defineNumbering } from "@/features/numbering/define-numbering";
import { requestNumbers } from "../request-numbers";

const target = {
  key: "requests.request",
  model: "Request",
  format: "REQ/{n}/{MM}/{YYYY}",
  reset: "monthly",
} as const;

describe("the numbers of requests", () => {
  it("are kept in Request.number under the key requests.request", () => {
    expect(requestNumbers).toMatchObject({
      key: "requests.request",
      model: "Request",
      field: "number",
      reset: "monthly",
      manual: "format",
      maxSkip: 10_000,
    });
  });

  it("need a field that is unique in the organization, at compile time", () => {
    expectTypeOf(() =>
      defineNumbering({ ...target, field: "number" }),
    ).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error Request has no unique constraint on the organization and the title
      defineNumbering({ ...target, field: "title" }),
    ).toBeFunction();
  });
});
