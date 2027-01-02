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
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { prisma } from "@/shared/lib/prisma";
import { addFollowUpCommand } from "../services/commands/add-follow-up-command";
import { deleteFollowUpReasonCommand } from "../services/commands/delete-follow-up-reason-command";
import {
  allowWrites,
  audits,
  createWorld,
  forgetTraces,
  INVALID_INPUT,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  SAVED_AT,
  seedCompany,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  CLOSED,
  LATE_EVENING,
  REASON_IN_USE,
  REASON_NOT_FOUND,
  seedFollowUp,
  seedReason,
  storedFollowUp,
  storedFollowUps,
  storedReasons,
} from "./follow-ups-fixture";
import { contactsTables, runWhileUncommitted } from "./people-fixture";

let world: World;
let northwind: string;
let noAnswer: string;
let quoteSent: string;
let foreign: string;

const remove = (id = noAnswer) => deleteFollowUpReasonCommand({ id });

const seed = (reasonId: string | null, fields: object = {}) =>
  seedFollowUp(world.orgA, "2027-03-10", {
    companyId: northwind,
    reasonId,
    ...fields,
  });

async function expectRefused(
  call: () => Promise<unknown>,
  answer: object,
): Promise<void> {
  const before = await contactsTables();

  expect(await call()).toEqual(answer);

  expect(await contactsTables()).toEqual(before);
  expect(received).toEqual([]);
  expect(audits).toEqual([]);
}

beforeAll(recordTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: LATE_EVENING });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  northwind = await seedCompany(world.orgA, "Northwind");
  noAnswer = await seedReason(world.orgA, "No answer");
  quoteSent = await seedReason(world.orgA, "Quote sent");
  foreign = await seedReason(world.orgB, "Foreign");
  forgetTraces();
});

afterEach(async () => {
  vi.useRealTimers();
  await allowWrites();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("deleting a reason", () => {
  it("removes only this one and sends its id", async () => {
    await seed(quoteSent);

    expect(await remove()).toEqual({ success: true });

    expect(await storedReasons(world.orgA)).toEqual(["Quote sent"]);
    expect(await storedReasons(world.orgB)).toEqual(["Foreign"]);
    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.follow-up-reason-deleted",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { reasonId: noAnswer },
      }),
    ]);
    expect(audits).toMatchObject([
      {
        action: "contacts.follow-up-reason-deleted",
        entityType: "contacts.follow-up-reason",
        entityId: noAnswer,
      },
    ]);
  });

  it("empties it in the closed follow-ups, and the others keep theirs", async () => {
    const done = await seed(noAnswer, CLOSED);
    const cancelled = await seed(noAnswer, {
      closedAt: SAVED_AT,
      outcome: "cancelled",
      note: "Kept",
    });
    const other = await seed(quoteSent, CLOSED);

    expect(await remove()).toEqual({ success: true });

    expect(await storedFollowUp(done)).toMatchObject({
      reasonId: null,
      closedAt: SAVED_AT,
      outcome: "done",
    });
    expect(await storedFollowUp(cancelled)).toMatchObject({
      reasonId: null,
      outcome: "cancelled",
      note: "Kept",
    });
    expect(await storedFollowUp(other)).toMatchObject({ reasonId: quoteSent });
  });

  it("is refused while an open follow-up has it, and the closed ones keep it", async () => {
    await seed(noAnswer);
    await seed(noAnswer, CLOSED);

    await expectRefused(remove, REASON_IN_USE);
  });

  it("is refused while an open follow-up of an archived company has it", async () => {
    await seed(noAnswer, {
      companyId: await seedCompany(world.orgA, "Old", { archivedAt: SAVED_AT }),
    });

    await expectRefused(remove, REASON_IN_USE);
  });

  it("is refused while a follow-up with it is being added", async () => {
    await seed(noAnswer, CLOSED);

    expect(
      await runWhileUncommitted(
        async (tx) => {
          await tx.followUp.create({
            data: {
              organizationId: world.orgA,
              companyId: northwind,
              reasonId: noAnswer,
              dueOn: new Date("2027-03-10T00:00:00.000Z"),
            },
          });
        },
        () => remove(),
      ),
    ).toEqual(REASON_IN_USE);

    expect(await storedReasons(world.orgA)).toEqual([
      "No answer",
      "Quote sent",
    ]);
    expect(await storedFollowUps(world.orgA)).toMatchObject([
      { reasonId: noAnswer },
      { reasonId: noAnswer },
    ]);
    expect(received).toEqual([]);
  });

  it("that goes first leaves no follow-up with it", async () => {
    expect(
      await runWhileUncommitted(
        async (tx) => {
          await tx.followUpReason.deleteMany({
            where: { id: noAnswer, organizationId: world.orgA },
          });
        },
        () =>
          addFollowUpCommand({
            dueOn: "2027-03-10",
            reasonId: noAnswer,
            note: null,
            companyId: northwind,
            personId: null,
          }),
      ),
    ).toMatchObject({ success: false });

    expect(await storedFollowUps(world.orgA)).toEqual([]);
    expect(received).toEqual([]);
  });

  it("twice at the same moment works once", async () => {
    const results = await Promise.all([remove(), remove()]);

    expect(results).toContainEqual({ success: true });
    expect(results).toContainEqual(REASON_NOT_FOUND);
    expect(received).toHaveLength(1);
  });

  it("does not find a foreign or an unknown reason", async () => {
    await seedFollowUp(world.orgB, "2027-03-10", {
      companyId: await seedCompany(world.orgB, "Foreign"),
      reasonId: foreign,
    });

    for (const id of [foreign, UNKNOWN_ID]) {
      await expectRefused(() => remove(id), REASON_NOT_FOUND);
    }
  });

  it("leaves the closed follow-ups of another organization", async () => {
    const closed = await seedFollowUp(world.orgB, "2027-03-10", {
      companyId: await seedCompany(world.orgB, "Foreign"),
      reasonId: foreign,
      ...CLOSED,
    });

    await expectRefused(() => remove(foreign), REASON_NOT_FOUND);
    expect(await storedFollowUp(closed)).toMatchObject({ reasonId: foreign });
  });

  it.each([[undefined], [{}], [{ id: "no-answer" }]])(
    "is refused with the input %j",
    async (input) => {
      await expectRefused(
        () => deleteFollowUpReasonCommand(input),
        INVALID_INPUT,
      );
    },
  );

  it("is refused by the database, and the closed follow-ups keep it", async () => {
    await seed(noAnswer, CLOSED);
    await refuseWrites("contact_follow_up_reasons", "DELETE");

    await expectRefused(remove, SAVE_FAILED);
  });
});
