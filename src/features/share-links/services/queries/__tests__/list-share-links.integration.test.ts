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
vi.mock(
  "next/headers",
  async () => (await import("../../../__tests__/openings-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/openings-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/openings-mocks")).routingThatRedirects,
);
vi.mock("@/modules.data.generated", async (importOriginal) =>
  (await import("../../../__tests__/openings-mocks")).withTestModule(
    await importOriginal<typeof import("@/modules.data.generated")>(),
  ),
);
vi.mock("@/server-registry.generated", async (importOriginal) =>
  (await import("../../../__tests__/openings-mocks")).withTestTargets(
    await importOriginal<typeof import("@/server-registry.generated")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { turnEverythingOn, turnOff } from "../../../__tests__/openings-mocks";
import { ORG_A, ORG_B } from "../../../__tests__/share-links-fixture";
import {
  createWorld,
  IN_A_MONTH,
  NOW,
  OTHER_RECORD_ID,
  RECORD_ID,
  REDIRECT_TO_SIGN_IN,
  seedLink,
  seedOpening,
  signInAs,
  signOut,
  type World,
  YESTERDAY,
} from "../../../__tests__/openings-world";
import { listShareLinks } from "../list-share-links-query";

const RECORD = { target: "test.record", targetId: RECORD_ID };
const FORM = { target: "test.form", targetId: RECORD_ID };
const DENIED = { name: "DomainError", code: "core.denied" };

let world: World;

beforeEach(async () => {
  world = await createWorld();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  signInAs(world.paula, ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
  turnEverythingOn();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the links of a record", () => {
  it("are none before the first one is made", async () => {
    expect(await listShareLinks(RECORD)).toEqual([]);
  });

  it("come newest first, with these fields and nothing else", async () => {
    const day = (number: string) => new Date(`2027-02-${number}T10:00:00.000Z`);
    const middle = await seedLink(ORG_A, {
      tokenHash: "hash-2",
      createdAt: day("12"),
      createdById: world.quinn.id,
      expiresAt: day("20"),
    });
    const newest = await seedLink(ORG_A, {
      tokenHash: "hash-3",
      createdAt: day("13"),
      createdById: world.olga.id,
      lastOpenedAt: YESTERDAY,
    });
    const oldest = await seedLink(ORG_A, {
      tokenHash: "hash-1",
      createdAt: day("11"),
      revokedAt: day("15"),
      revokedById: world.olga.id,
    });
    await seedOpening(ORG_A, newest, "opened", YESTERDAY);

    expect(await listShareLinks(RECORD)).toStrictEqual([
      {
        id: newest,
        state: "active",
        createdAt: new Date("2027-02-13T10:00:00.000Z"),
        createdByName: "olga",
        expiresAt: IN_A_MONTH,
        revokedAt: null,
        openings: 1,
        lastOpenedAt: YESTERDAY,
      },
      {
        id: middle,
        state: "expired",
        createdAt: new Date("2027-02-12T10:00:00.000Z"),
        createdByName: "quinn",
        expiresAt: new Date("2027-02-20T10:00:00.000Z"),
        revokedAt: null,
        openings: 0,
        lastOpenedAt: null,
      },
      {
        id: oldest,
        state: "revoked",
        createdAt: new Date("2027-02-11T10:00:00.000Z"),
        createdByName: null,
        expiresAt: IN_A_MONTH,
        revokedAt: new Date("2027-02-15T10:00:00.000Z"),
        openings: 0,
        lastOpenedAt: null,
      },
    ]);
  });

  it("come newest first also when their ids sort the other way", async () => {
    const newest = "0190a000-0000-7000-8000-0000000000e1";
    const middle = "0190a000-0000-7000-8000-0000000000e2";
    const oldest = "0190a000-0000-7000-8000-0000000000e3";
    await seedLink(ORG_A, {
      id: middle,
      tokenHash: "hash-2",
      createdAt: new Date("2027-02-12T10:00:00.000Z"),
    });
    await seedLink(ORG_A, {
      id: oldest,
      tokenHash: "hash-1",
      createdAt: new Date("2027-02-11T10:00:00.000Z"),
    });
    await seedLink(ORG_A, {
      id: newest,
      tokenHash: "hash-3",
      createdAt: new Date("2027-02-13T10:00:00.000Z"),
    });

    expect((await listShareLinks(RECORD)).map((link) => link.id)).toEqual([
      newest,
      middle,
      oldest,
    ]);
  });

  it.each([
    ["active", "a millisecond before its end", "10:00:00.001", null],
    ["expired", "at its end", "10:00:00.000", null],
    ["expired", "after its end", "09:59:59.999", null],
    ["revoked", "closed before its end", "10:00:00.001", YESTERDAY],
    ["revoked", "closed and after its end", "09:59:59.999", YESTERDAY],
  ])("are %s %s", async (state, _label, end, revokedAt) => {
    await seedLink(ORG_A, {
      expiresAt: new Date(`2027-03-01T${end}Z`),
      revokedAt,
    });

    expect(await listShareLinks(RECORD)).toMatchObject([{ state }]);
  });

  it("count only openings, and not attempts after the end", async () => {
    const id = await seedLink(ORG_A, { lastOpenedAt: NOW });
    await seedOpening(ORG_A, id, "opened", YESTERDAY);
    await seedOpening(ORG_A, id, "opened", NOW);
    await seedOpening(ORG_A, id, "opened", NOW);
    await seedOpening(ORG_A, id, "expired", NOW);
    await seedOpening(ORG_A, id, "expired", NOW);
    await seedOpening(ORG_A, id, "revoked", NOW);

    expect(await listShareLinks(RECORD)).toMatchObject([
      { openings: 3, lastOpenedAt: NOW },
    ]);
  });

  it("are not those of another record, another kind or another organization", async () => {
    const id = await seedLink(ORG_A);
    await seedLink(ORG_A, { tokenHash: "hash-2", targetId: OTHER_RECORD_ID });
    await seedLink(ORG_A, { tokenHash: "hash-3", target: "test.form" });
    const ofB = await seedLink(ORG_B);

    expect((await listShareLinks(RECORD)).map((link) => link.id)).toEqual([id]);
    signInAs(world.celina, ORG_B);
    expect((await listShareLinks(RECORD)).map((link) => link.id)).toEqual([
      ofB,
    ]);
  });
});

describe("a person who asks for the links", () => {
  it("needs the permission of this target and not of another", async () => {
    await seedLink(ORG_A);
    const form = await seedLink(ORG_A, {
      tokenHash: "hash-2",
      target: "test.form",
    });

    await expect(listShareLinks(FORM)).rejects.toMatchObject(DENIED);
    signInAs(world.quinn, ORG_A);
    await expect(listShareLinks(RECORD)).rejects.toMatchObject(DENIED);
    expect(await listShareLinks(FORM)).toMatchObject([{ id: form }]);
  });

  it("is led to the sign-in page without a session", async () => {
    signOut();

    await expect(listShareLinks(RECORD)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });

  it("gets a page that does not exist while the module is off", async () => {
    turnOff("share-links");

    await expect(listShareLinks(RECORD)).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it("sees them in service mode without a confirmation", async () => {
    const id = await seedLink(ORG_A);
    signInAs(world.support, ORG_A);

    expect(await listShareLinks(RECORD)).toMatchObject([{ id }]);
  });
});
