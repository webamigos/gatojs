import { beforeEach, describe, expect, it, vi } from "vitest";

const { written } = vi.hoisted(() => ({ written: [] as unknown[] }));

vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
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

beforeEach(() => {
  written.length = 0;
});

describe("the subscribers of quotes", () => {
  it("have a fixed id", () => {
    expect(
      Object.entries(subscribers).map(([event, { id }]) => [event, id]),
    ).toEqual([
      ["quotes.accepted", "quotes.mail-accepted"],
      ["quotes.rejected", "quotes.mail-rejected"],
      ["quotes.created", "quotes.audit-created"],
      ["quotes.version-created", "quotes.audit-version-created"],
      ["contacts.person-erased", "quotes.forget-person"],
    ]);
  });

  it("write a new quote to the log with the person", async () => {
    const { run } = subscribers["quotes.created"] as unknown as {
      run: (event: unknown) => Promise<void>;
    };

    await run(
      Object.freeze({
        id: "0190a000-0000-7000-8000-0000000000e1",
        occurredAt: "2027-03-01T10:00:00.000Z",
        name: "quotes.created",
        scope: "organization",
        organizationId: ORGANIZATION,
        actorUserId: "user-anna",
        serviceMode: true,
        impersonatedBy: "user-boss",
        payload: Object.freeze({
          quoteId: "quote-1",
          number: "Q/1/2027",
          versionId: "version-1",
          versionNumber: 1,
        }),
      }),
    );

    expect(written).toEqual([
      expect.objectContaining({
        organizationId: ORGANIZATION,
        actorUserId: "user-anna",
        serviceMode: true,
        impersonatedBy: "user-boss",
        action: "quotes.created",
        entityType: "quotes.quote",
        entityId: "quote-1",
      }),
    ]);
  });
});
