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

function contactEvent(name: string, payload: object) {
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
    contactEvent(name, payload),
  );
}

beforeEach(() => {
  written.length = 0;
});

describe("the log of changes of contacts", () => {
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
      "contacts.person-created": {
        id: "contacts.audit-person-created",
        run: expect.any(Function),
      },
      "contacts.person-updated": {
        id: "contacts.audit-person-updated",
        run: expect.any(Function),
      },
      "contacts.person-linked": {
        id: "contacts.audit-person-linked",
        run: expect.any(Function),
      },
      "contacts.person-unlinked": {
        id: "contacts.audit-person-unlinked",
        run: expect.any(Function),
      },
      "contacts.person-erased": {
        id: "contacts.audit-person-erased",
        run: expect.any(Function),
      },
      "contacts.entry-added": {
        id: "contacts.audit-entry-added",
        run: expect.any(Function),
      },
      "contacts.entry-updated": {
        id: "contacts.audit-entry-updated",
        run: expect.any(Function),
      },
      "contacts.entry-deleted": {
        id: "contacts.audit-entry-deleted",
        run: expect.any(Function),
      },
      "contacts.follow-up-added": {
        id: "contacts.audit-follow-up-added",
        run: expect.any(Function),
      },
      "contacts.follow-up-updated": {
        id: "contacts.audit-follow-up-updated",
        run: expect.any(Function),
      },
      "contacts.follow-up-closed": {
        id: "contacts.audit-follow-up-closed",
        run: expect.any(Function),
      },
      "contacts.follow-up-reason-saved": {
        id: "contacts.audit-follow-up-reason-saved",
        run: expect.any(Function),
      },
      "contacts.follow-up-reason-deleted": {
        id: "contacts.audit-follow-up-reason-deleted",
        run: expect.any(Function),
      },
      "contacts.group-saved": {
        id: "contacts.audit-group-saved",
        run: expect.any(Function),
      },
      "contacts.group-deleted": {
        id: "contacts.audit-group-deleted",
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

  it.each([
    [
      "contacts.person-created",
      { personId: "person-1" },
      { entityType: "contacts.person", entityId: "person-1" },
    ],
    [
      "contacts.person-updated",
      { personId: "person-1", changedFields: ["lastName"] },
      {
        entityType: "contacts.person",
        entityId: "person-1",
        newData: { changedFields: ["lastName"] },
      },
    ],
    [
      "contacts.person-linked",
      { companyId: "company-1", personId: "person-1" },
      {
        entityType: "contacts.company",
        entityId: "company-1",
        newData: { personId: "person-1" },
      },
    ],
    [
      "contacts.person-unlinked",
      { companyId: "company-1", personId: "person-1" },
      {
        entityType: "contacts.company",
        entityId: "company-1",
        newData: { personId: "person-1" },
      },
    ],
    [
      "contacts.person-erased",
      { personId: "person-1" },
      { entityType: "contacts.person", entityId: "person-1" },
    ],
    [
      "contacts.entry-added",
      {
        entryId: "entry-1",
        companyId: "company-1",
        personId: null,
        kind: "call",
      },
      {
        entityType: "contacts.entry",
        entityId: "entry-1",
        newData: { companyId: "company-1", personId: null, kind: "call" },
      },
    ],
    [
      "contacts.entry-updated",
      {
        entryId: "entry-1",
        companyId: null,
        personId: "person-1",
        changedFields: ["text"],
      },
      {
        entityType: "contacts.entry",
        entityId: "entry-1",
        newData: {
          companyId: null,
          personId: "person-1",
          changedFields: ["text"],
        },
      },
    ],
    [
      "contacts.entry-deleted",
      { entryId: "entry-1", companyId: "company-1", personId: "person-1" },
      {
        entityType: "contacts.entry",
        entityId: "entry-1",
        newData: { companyId: "company-1", personId: "person-1" },
      },
    ],
    [
      "contacts.follow-up-added",
      { followUpId: "follow-up-1", companyId: "company-1", personId: null },
      {
        entityType: "contacts.follow-up",
        entityId: "follow-up-1",
        newData: { companyId: "company-1", personId: null },
      },
    ],
    [
      "contacts.follow-up-updated",
      {
        followUpId: "follow-up-1",
        companyId: null,
        personId: "person-1",
        changedFields: ["dueOn", "note"],
      },
      {
        entityType: "contacts.follow-up",
        entityId: "follow-up-1",
        newData: {
          companyId: null,
          personId: "person-1",
          changedFields: ["dueOn", "note"],
        },
      },
    ],
    [
      "contacts.follow-up-closed",
      {
        followUpId: "follow-up-1",
        companyId: "company-1",
        personId: "person-1",
        outcome: "cancelled",
      },
      {
        entityType: "contacts.follow-up",
        entityId: "follow-up-1",
        newData: {
          companyId: "company-1",
          personId: "person-1",
          outcome: "cancelled",
        },
      },
    ],
    [
      "contacts.follow-up-reason-saved",
      { reasonId: "reason-1" },
      { entityType: "contacts.follow-up-reason", entityId: "reason-1" },
    ],
    [
      "contacts.follow-up-reason-deleted",
      { reasonId: "reason-1" },
      { entityType: "contacts.follow-up-reason", entityId: "reason-1" },
    ],
    [
      "contacts.group-saved",
      { groupId: "group-1" },
      { entityType: "contacts.group", entityId: "group-1" },
    ],
    [
      "contacts.group-deleted",
      { groupId: "group-1" },
      { entityType: "contacts.group", entityId: "group-1" },
    ],
  ])("has one entry for %s", async (name, payload, entry) => {
    await send(name, payload);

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
