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

const ORGANIZATION = "0190a000-0000-7000-8000-00000000000a";

type Subscribers = Record<
  string,
  { id: string; run: (event: unknown) => Promise<void> }
>;

function companyEvent(name: string, payload: object) {
  return Object.freeze({
    id: "0190a000-0000-7000-8000-0000000000e1",
    occurredAt: "2027-03-01T10:00:00.000Z",
    name,
    scope: "organization",
    organizationId: ORGANIZATION,
    actorUserId: "user-anna",
    serviceMode: true,
    impersonatedBy: "user-boss",
    payload: Object.freeze(payload),
  });
}

async function send(name: string, payload: object): Promise<void> {
  await (subscribers as unknown as Subscribers)[name]?.run(
    companyEvent(name, payload),
  );
}

beforeEach(() => {
  written.length = 0;
});

describe("the log of changes of companies", () => {
  it("has a fixed id for each subscriber, and none for the archive", () => {
    expect(subscribers).toEqual({
      "contacts.company-created": {
        id: "contacts.audit-company-created",
        run: expect.any(Function),
      },
      "contacts.company-updated": {
        id: "contacts.audit-company-updated",
        run: expect.any(Function),
      },
    });
  });

  it("has the new company and the person", async () => {
    await send("contacts.company-created", { companyId: "company-1" });

    expect(written).toEqual([
      {
        organizationId: ORGANIZATION,
        actorUserId: "user-anna",
        serviceMode: true,
        impersonatedBy: "user-boss",
        action: "contacts.company-created",
        entityType: "contacts.company",
        entityId: "company-1",
      },
    ]);
  });

  it("has the names of the changed fields", async () => {
    await send("contacts.company-updated", {
      companyId: "company-1",
      changedFields: ["city", "email"],
    });

    expect(written).toEqual([
      {
        organizationId: ORGANIZATION,
        actorUserId: "user-anna",
        serviceMode: true,
        impersonatedBy: "user-boss",
        action: "contacts.company-updated",
        entityType: "contacts.company",
        entityId: "company-1",
        newData: { changedFields: ["city", "email"] },
      },
    ]);
  });
});
