import { beforeEach, describe, expect, it, vi } from "vitest";

const { written } = vi.hoisted(() => ({ written: [] as unknown[] }));

vi.mock("@/server-registry.generated", () => ({
  gatoConfig: {},
  auditSinks: [
    async (event: unknown) => {
      written.push(event);
    },
  ],
}));

import { subscribers } from "../subscribers";
import { ORG_A } from "./inquiries-data";

type Subscribers = Record<
  string,
  { id: string; run: (event: unknown) => Promise<void> }
>;

async function tellOfChange(change: string, origin: object): Promise<void> {
  await (subscribers as unknown as Subscribers)["inquiries.form-changed"]?.run(
    Object.freeze({
      id: "0190a000-0000-7000-8000-0000000000e1",
      occurredAt: "2027-03-01T10:00:00.000Z",
      name: "inquiries.form-changed",
      scope: "organization",
      organizationId: ORG_A,
      actorUserId: "user-olga",
      ...origin,
      payload: Object.freeze({ formId: "form-1", change }),
    }),
  );
}

beforeEach(() => {
  written.length = 0;
});

describe("the audit log of forms", () => {
  it.each(["created", "updated", "address-changed", "closed", "opened"])(
    "has the form, the person and the change when a form was %s",
    async (change) => {
      await tellOfChange(change, {
        serviceMode: true,
        impersonatedBy: "user-boss",
      });

      expect(written).toEqual([
        {
          organizationId: ORG_A,
          actorUserId: "user-olga",
          serviceMode: true,
          impersonatedBy: "user-boss",
          action: "inquiries.form-changed",
          entityType: "inquiries.form",
          entityId: "form-1",
          newData: { change },
        },
      ]);
    },
  );

  it("says so when nobody was in service mode or impersonated", async () => {
    await tellOfChange("closed", { serviceMode: false, impersonatedBy: null });

    expect(written).toMatchObject([
      { serviceMode: false, impersonatedBy: null },
    ]);
  });

  it("has a subscriber with a fixed id", () => {
    expect(subscribers["inquiries.form-changed"]).toMatchObject({
      id: "inquiries.audit-form-changed",
    });
  });

  it("has no received inquiries", () => {
    expect(Object.keys(subscribers)).toEqual(["inquiries.form-changed"]);
  });
});
