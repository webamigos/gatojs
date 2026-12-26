import { describe, expectTypeOf, it } from "vitest";
import { defineWorkflow } from "@/features/workflows/define-workflow";

const status = { labelKey: "status", badge: "outline" } as const;

const withinTheEnum = {
  key: "requests.visibility",
  model: "Upload",
  field: "visibility",
  initial: "ORGANIZATION",
  statuses: { ORGANIZATION: status, PUBLIC: status },
  transitions: {
    publish: {
      from: ["ORGANIZATION"],
      to: "PUBLIC",
      permission: null,
      labelKey: "publish",
    },
  },
} as const;

const outsideTheEnum = {
  ...withinTheEnum,
  statuses: { ORGANIZATION: status, DRAFT: status },
  transitions: {
    hide: {
      from: ["ORGANIZATION"],
      to: "DRAFT",
      permission: null,
      labelKey: "hide",
    },
  },
} as const;

describe("a workflow on a Prisma enum at compile time", () => {
  it("accepts the values of the enum", () => {
    expectTypeOf(() => defineWorkflow(withinTheEnum)).toBeFunction();
  });

  it("refuses a status outside the enum", () => {
    expectTypeOf(() =>
      // @ts-expect-error DRAFT is not a value of UploadVisibility
      defineWorkflow(outsideTheEnum),
    ).toBeFunction();
  });
});
