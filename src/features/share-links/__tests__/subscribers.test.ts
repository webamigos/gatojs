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
import { ORG_A } from "./share-links-fixture";

type Subscribers = Record<
  string,
  { id: string; run: (event: unknown) => Promise<void> }
>;

function linkEvent(name: string) {
  return Object.freeze({
    id: "0190a000-0000-7000-8000-0000000000e1",
    occurredAt: "2027-03-01T10:00:00.000Z",
    name,
    scope: "organization",
    organizationId: ORG_A,
    actorUserId: "user-anna",
    serviceMode: true,
    impersonatedBy: "user-boss",
    payload: Object.freeze({
      shareLinkId: "link-1",
      target: "quotes.version",
      targetId: "version-1",
    }),
  });
}

beforeEach(() => {
  written.length = 0;
});

describe("the log of changes", () => {
  it("has a fixed id for each of its subscribers", () => {
    expect(subscribers).toMatchObject({
      "share-links.created": { id: "share-links.audit-created" },
      "share-links.revoked": { id: "share-links.audit-revoked" },
    });
  });

  it("has no openings, which have their own table", () => {
    expect(Object.keys(subscribers)).toEqual([
      "share-links.created",
      "share-links.revoked",
    ]);
  });

  it.each(["share-links.created", "share-links.revoked"])(
    "has the link, its record and the person of %s",
    async (name) => {
      await (subscribers as unknown as Subscribers)[name]?.run(linkEvent(name));

      expect(written).toEqual([
        {
          organizationId: ORG_A,
          actorUserId: "user-anna",
          serviceMode: true,
          impersonatedBy: "user-boss",
          action: name,
          entityType: "ShareLink",
          entityId: "link-1",
          newData: { target: "quotes.version", targetId: "version-1" },
        },
      ]);
    },
  );
});
