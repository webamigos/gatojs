import { setTimeout as pause } from "node:timers/promises";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { runWhileUncommitted } from "@/features/contacts/__tests__/people-fixture";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import {
  createWorld,
  IN_A_MONTH,
  NOW,
  OTHER_RECORD_ID,
  RECORD_ID,
  seedLink,
  storedLink,
  UNKNOWN_ID,
  YESTERDAY,
} from "../../__tests__/openings-world";
import {
  ORG_A,
  ORG_B,
  OTHER_SECRET_HASH,
} from "../../__tests__/share-links-fixture";
import { holdShareLink } from "../hold-share-link";

const LONGER_THAN_A_FREE_WRITE_MS = 500;

beforeEach(async () => {
  await createWorld();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function hold(
  id: string,
  { organizationId = ORG_A, target = "test.record", targetId = RECORD_ID } = {},
  whileHeld: () => Promise<void> = async () => undefined,
): Promise<boolean> {
  return runInRequestOrganization({ organizationId }, () =>
    prisma.$transaction(async (tx) => {
      const isHeld = await holdShareLink(tx, target, {
        id,
        organizationId,
        targetId,
      });
      await whileHeld();
      return isHeld;
    }),
  );
}

function close(id: string) {
  return prisma.shareLink.updateMany({
    where: { id, organizationId: ORG_A, revokedAt: null },
    data: { revokedAt: NOW },
  });
}

describe("a link held inside a transaction", () => {
  it("is true for a link that works, and changes nothing in its row", async () => {
    const id = await seedLink(ORG_A);
    const before = await storedLink(ORG_A, id);

    expect(await hold(id)).toBe(true);

    expect(await storedLink(ORG_A, id)).toEqual(before);
  });

  it("works until its end and not at it", async () => {
    const last = await seedLink(ORG_A, {
      expiresAt: new Date("2027-03-01T10:00:00.001Z"),
    });
    const ended = await seedLink(ORG_A, {
      tokenHash: OTHER_SECRET_HASH,
      expiresAt: new Date("2027-03-01T10:00:00.000Z"),
    });

    expect(await hold(last)).toBe(true);
    expect(await hold(ended)).toBe(false);
  });

  it("is false for a closed link, which stays closed as it was", async () => {
    const id = await seedLink(ORG_A, { revokedAt: YESTERDAY });

    expect(await hold(id)).toBe(false);

    expect(await storedLink(ORG_A, id)).toMatchObject({
      revokedAt: YESTERDAY,
      expiresAt: IN_A_MONTH,
    });
  });

  it.each<[string, Parameters<typeof hold>[1]]>([
    ["another organization", { organizationId: ORG_B }],
    ["another kind of record", { target: "test.form" }],
    ["another record", { targetId: OTHER_RECORD_ID }],
  ])("is false for a link of %s", async (_name, place) => {
    expect(await hold(await seedLink(ORG_A), place)).toBe(false);
  });

  it("is false for an unknown link, also next to one that works", async () => {
    await seedLink(ORG_A);

    expect(await hold(UNKNOWN_ID)).toBe(false);
  });
});

describe("a link closed at the same moment", () => {
  it("waits until the transaction that holds it ends", async () => {
    const id = await seedLink(ORG_A);
    let isClosed = false;
    let closing: Promise<unknown> = Promise.resolve();

    const isHeld = await hold(id, {}, async () => {
      closing = close(id).then(() => {
        isClosed = true;
      });
      await pause(LONGER_THAN_A_FREE_WRITE_MS);
      expect(isClosed).toBe(false);
    });
    await closing;

    expect(isHeld).toBe(true);
    expect(await storedLink(ORG_A, id)).toMatchObject({ revokedAt: NOW });
  });

  it("is not held when the closing came first", async () => {
    const id = await seedLink(ORG_A);

    const isHeld = await runWhileUncommitted(
      async (tx) => {
        await tx.shareLink.updateMany({
          where: { id, organizationId: ORG_A },
          data: { revokedAt: NOW },
        });
      },
      () => hold(id),
    );

    expect(isHeld).toBe(false);
  });
});
