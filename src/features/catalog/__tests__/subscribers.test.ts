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

beforeEach(() => {
  written.length = 0;
});

describe("the log of changes of the catalog", () => {
  it("has a fixed id for each subscriber, and none for the archive and the prices", () => {
    expect(
      Object.fromEntries(
        Object.entries(subscribers).map(([event, { id }]) => [event, id]),
      ),
    ).toEqual({
      "catalog.dictionary-changed": "catalog.audit-dictionary-changed",
      "catalog.settings-changed": "catalog.audit-settings-changed",
      "catalog.product-created": "catalog.audit-product-created",
      "catalog.product-updated": "catalog.audit-product-updated",
      "catalog.price-list-saved": "catalog.audit-price-list-saved",
      "catalog.costs-changed": "catalog.audit-costs-changed",
    });
  });

  it.each([
    [
      "catalog.dictionary-changed",
      { kind: "unit", change: "deleted", id: "unit-1" },
      {
        entityType: "catalog.unit",
        entityId: "unit-1",
        newData: { change: "deleted" },
      },
    ],
    [
      "catalog.dictionary-changed",
      { kind: "tax-rate", change: "added", id: "rate-1" },
      {
        entityType: "catalog.tax-rate",
        entityId: "rate-1",
        newData: { change: "added" },
      },
    ],
    [
      "catalog.settings-changed",
      { changedFields: ["currency", "defaultMinMarginPercent"] },
      {
        entityType: "catalog.settings",
        entityId: ORGANIZATION,
        newData: { changedFields: ["currency", "defaultMinMarginPercent"] },
      },
    ],
    [
      "catalog.product-created",
      { productId: "product-1" },
      { entityType: "catalog.product", entityId: "product-1" },
    ],
    [
      "catalog.product-updated",
      { productId: "product-1", changedFields: ["name"] },
      {
        entityType: "catalog.product",
        entityId: "product-1",
        newData: { changedFields: ["name"] },
      },
    ],
    [
      "catalog.costs-changed",
      { productId: "product-1" },
      { entityType: "catalog.product", entityId: "product-1" },
    ],
    [
      "catalog.price-list-saved",
      {
        priceListId: "list-1",
        change: "changed",
        changedFields: ["validTo"],
      },
      {
        entityType: "catalog.price-list",
        entityId: "list-1",
        newData: { change: "changed", changedFields: ["validTo"] },
      },
    ],
  ])("writes %s %j with the person", async (name, payload, entry) => {
    await (subscribers as unknown as Subscribers)[name]?.run(
      Object.freeze({
        id: "0190a000-0000-7000-8000-0000000000e1",
        occurredAt: "2027-03-01T10:00:00.000Z",
        name,
        scope: "organization",
        organizationId: ORGANIZATION,
        actorUserId: "user-anna",
        serviceMode: true,
        impersonatedBy: "user-boss",
        payload: Object.freeze(payload),
      }),
    );

    expect(written).toEqual([
      {
        organizationId: ORGANIZATION,
        actorUserId: "user-anna",
        serviceMode: true,
        impersonatedBy: "user-boss",
        action: name,
        ...entry,
      },
    ]);
  });
});
