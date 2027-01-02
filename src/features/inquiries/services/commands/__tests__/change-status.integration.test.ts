import {
  afterAll,
  afterEach,
  beforeAll,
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
  async () => (await import("../../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () =>
    (await import("../../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);

import { prisma } from "@/shared/lib/prisma";
import { ORG_A } from "../../../__tests__/inquiries-data";
import {
  confirmationOf,
  createWorld,
  NOW,
  received,
  recordEvents,
  seedForm,
  sentEvents,
  signInAs,
  type World,
} from "../../../__tests__/inquiries-fixture";
import {
  changeStatus,
  joinOrganization,
  seedInquiry,
  storedHistory,
  storedInquiry,
} from "../../../__tests__/inquiry-work-fixture";

let world: World;
let formId: string;

function statusEvent(
  recordId: string,
  transition: string,
  from: string,
  to: string,
) {
  return {
    name: "inquiries.status-changed",
    payload: {
      workflow: "inquiries.inquiry",
      recordId,
      statusChangeId: expect.any(String),
      transition,
      from,
      to,
    },
  };
}

beforeAll(recordEvents);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  formId = await seedForm(ORG_A);
  await signInAs(world.marek, ORG_A);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("starting an inquiry", () => {
  it("puts the person in charge, with one event and one entry of the history", async () => {
    const id = await seedInquiry(ORG_A, formId);
    const before = await storedInquiry(id);

    expect(await changeStatus(id, "start", "new")).toMatchObject({
      success: true,
      data: {
        recordId: id,
        transition: "start",
        from: "new",
        to: "in_progress",
      },
    });

    expect(await storedInquiry(id)).toEqual({
      ...before,
      status: "in_progress",
      statusSince: NOW,
      ownerId: world.marek.id,
      updatedAt: expect.any(Date),
    });
    expect(sentEvents()).toEqual([
      statusEvent(id, "start", "new", "in_progress"),
    ]);
    expect(received).toMatchObject([
      { organizationId: ORG_A, actorUserId: world.marek.id },
    ]);
    expect(await storedHistory()).toEqual([
      {
        organizationId: ORG_A,
        workflow: "inquiries.inquiry",
        recordId: id,
        transition: "start",
        fromStatus: "new",
        toStatus: "in_progress",
        actorUserId: world.marek.id,
        serviceMode: false,
        keptValues: null,
      },
    ]);
  });

  it("leaves somebody who is already in charge", async () => {
    const id = await seedInquiry(ORG_A, formId, { ownerId: world.olga.id });

    await changeStatus(id, "start", "new");

    expect(await storedInquiry(id)).toMatchObject({
      status: "in_progress",
      ownerId: world.olga.id,
    });
  });

  it("does not touch another inquiry", async () => {
    const id = await seedInquiry(ORG_A, formId);
    const other = await seedInquiry(ORG_A, formId);
    const before = await storedInquiry(other);

    await changeStatus(id, "start", "new");

    expect(await storedInquiry(other)).toEqual(before);
  });

  it("puts nobody in charge in service mode", async () => {
    const id = await seedInquiry(ORG_A, formId);
    await signInAs(world.support, ORG_A);

    expect(
      await changeStatus(id, "start", "new", undefined, confirmationOf(ORG_A)),
    ).toMatchObject({ success: true });

    expect(await storedInquiry(id)).toMatchObject({
      status: "in_progress",
      ownerId: null,
    });
    expect(await storedHistory()).toMatchObject([
      { actorUserId: world.support.id, serviceMode: true },
    ]);
  });

  it("puts a person from support in charge when this person is a member", async () => {
    const id = await seedInquiry(ORG_A, formId);
    await joinOrganization(world.support, ORG_A);
    await signInAs(world.support, ORG_A);

    await changeStatus(id, "start", "new");

    expect(await storedInquiry(id)).toMatchObject({
      status: "in_progress",
      ownerId: world.support.id,
    });
  });
});

describe("finishing an inquiry", () => {
  it.each([
    ["new", "quote"],
    ["new", "answered"],
    ["in_progress", "answered"],
    ["in_progress", "not-for-us"],
  ])(
    "that is %s saves the result %s, also in the history",
    async (from, result) => {
      const id = await seedInquiry(ORG_A, formId, { status: from });
      const before = await storedInquiry(id);

      expect(await changeStatus(id, "finish", from, { result })).toMatchObject({
        success: true,
        data: { from, to: "done" },
      });

      expect(await storedInquiry(id)).toEqual({
        ...before,
        status: "done",
        statusSince: NOW,
        result,
        updatedAt: expect.any(Date),
      });
      expect(sentEvents()).toEqual([statusEvent(id, "finish", from, "done")]);
      expect(await storedHistory()).toMatchObject([
        { transition: "finish", toStatus: "done", keptValues: { result } },
      ]);
    },
  );
});

describe("opening a finished inquiry again", () => {
  it("clears the result and leaves the person, the note and the history", async () => {
    const id = await seedInquiry(ORG_A, formId, {
      status: "in_progress",
      ownerId: world.olga.id,
      note: "Call on Monday",
    });
    await changeStatus(id, "finish", "in_progress", { result: "quote" });
    const before = await storedInquiry(id);

    expect(await changeStatus(id, "reopen", "done")).toMatchObject({
      success: true,
    });

    expect(before.result).toBe("quote");
    expect(await storedInquiry(id)).toEqual({
      ...before,
      status: "in_progress",
      result: null,
      updatedAt: expect.any(Date),
    });
    expect(
      (await storedHistory()).map(({ transition, keptValues }) => [
        transition,
        keptValues,
      ]),
    ).toEqual(
      expect.arrayContaining([
        ["finish", { result: "quote" }],
        ["reopen", null],
      ]),
    );
  });
});

describe("spam", () => {
  it.each(["new", "in_progress"])(
    "is an inquiry that was %s, and it goes back to new",
    async (from) => {
      const id = await seedInquiry(ORG_A, formId, {
        status: from,
        ownerId: world.olga.id,
      });

      expect(await changeStatus(id, "mark-spam", from)).toMatchObject({
        success: true,
      });
      expect(await storedInquiry(id)).toMatchObject({
        status: "spam",
        result: null,
      });

      expect(await changeStatus(id, "not-spam", "spam")).toMatchObject({
        success: true,
      });
      expect(await storedInquiry(id)).toMatchObject({
        status: "new",
        ownerId: world.olga.id,
      });
      expect(sentEvents()).toEqual([
        statusEvent(id, "mark-spam", from, "spam"),
        statusEvent(id, "not-spam", "spam", "new"),
      ]);
    },
  );
});
