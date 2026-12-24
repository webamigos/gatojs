import { describe, expectTypeOf, it } from "vitest";
import { defineNumbering } from "../define-numbering";

const shape = {
  key: "requests.request",
  format: "REQ/{n}",
  reset: "never",
} as const;

const uniqueText = {
  ...shape,
  model: "OrganizationModuleSetup",
  field: "moduleKey",
} as const;

const notUnique = { ...shape, model: "Invitation", field: "email" } as const;

const notText = { ...uniqueText, field: "finishedAt" } as const;

const uniqueWithoutOrganization = {
  ...shape,
  model: "User",
  field: "email",
} as const;

describe("the models defineNumbering accepts at compile time", () => {
  it("accepts a text field that is unique in the organization", () => {
    expectTypeOf(() => defineNumbering(uniqueText)).toBeFunction();
  });

  it("refuses a text field without a unique constraint with the organization", () => {
    expectTypeOf(() =>
      // @ts-expect-error Invitation has no unique constraint on the organization and the email
      defineNumbering(notUnique),
    ).toBeFunction();
  });

  it("refuses a field that is not text", () => {
    expectTypeOf(() =>
      // @ts-expect-error finishedAt is a date
      defineNumbering(notText),
    ).toBeFunction();
  });

  it("refuses a model that does not belong to an organization", () => {
    expectTypeOf(() =>
      // @ts-expect-error User has no organizationId
      defineNumbering(uniqueWithoutOrganization),
    ).toBeFunction();
  });
});
