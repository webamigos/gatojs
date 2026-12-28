import { describe, expectTypeOf, it } from "vitest";
import { defineWorkflow } from "@/features/workflows/define-workflow";

const status = { labelKey: "status", badge: "outline" } as const;

const change = {
  from: ["draft"],
  to: "active",
  permission: null,
  labelKey: "transition",
} as const;

const onEndpoint = {
  key: "requests.endpoint",
  model: "WebhookEndpoint",
  field: "url",
  initial: "draft",
  statuses: { draft: status, active: status },
  transitions: { change },
} as const;

const onEvent = {
  ...onEndpoint,
  model: "WebhookEvent",
  field: "type",
  since: "occurredAt",
} as const;

const sinceUpdated = { ...onEndpoint, since: "updatedAt" } as const;

describe("the updatedAt field of a workflow at compile time", () => {
  it("cannot be since, because every edit changes it", () => {
    expectTypeOf(() => defineWorkflow(onEvent)).toBeFunction();
    expectTypeOf(() =>
      // @ts-expect-error every edit of the record would restart the waiting
      defineWorkflow(sinceUpdated),
    ).toBeFunction();
  });

  it("cannot be covered by approvals, because every edit would drop them", () => {
    expectTypeOf(() =>
      defineWorkflow({
        ...onEndpoint,
        transitions: {
          change: {
            ...change,
            approvals: { covers: ["createdAt"], needs: () => [] },
          },
        },
      }),
    ).toBeFunction();
    expectTypeOf(() =>
      defineWorkflow({
        ...onEndpoint,
        transitions: {
          change: {
            ...change,
            approvals: {
              // @ts-expect-error every edit of the record would drop its approvals
              covers: ["updatedAt"],
              needs: () => [],
            },
          },
        },
      }),
    ).toBeFunction();
  });
});
