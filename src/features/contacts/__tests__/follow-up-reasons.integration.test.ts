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
import { saveFollowUpReasonCommand } from "../services/commands/save-follow-up-reason-command";
import {
  allowWrites,
  audits,
  createWorld,
  DENIED,
  forgetTraces,
  giveRole,
  INVALID_INPUT,
  NOW,
  received,
  recordTraces,
  refuseWrites,
  SAVE_FAILED,
  signInAs,
  UNKNOWN_ID,
  type World,
} from "./contacts-fixture";
import {
  REASON_NAME_TAKEN,
  REASON_NOT_FOUND,
  seedReason,
  storedReasons,
} from "./follow-ups-fixture";
import { addFollowUpReasonsCommand } from "../services/commands/add-follow-up-reasons-command";
import { deleteFollowUpReasonCommand } from "../services/commands/delete-follow-up-reason-command";
import { contactsTables } from "./people-fixture";

const USUAL = [
  "Quote sent",
  "No answer",
  "Asked to call later",
  "Decision pending",
];

let world: World;
let noAnswer: string;
let foreign: string;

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
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createWorld();
  await signInAs(world.olga, world.orgA);
  noAnswer = await seedReason(world.orgA, "No answer");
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

describe("saving a reason", () => {
  it("adds one with a trimmed name, and another organization keeps its own", async () => {
    expect(
      await saveFollowUpReasonCommand({ name: " Decyzja w Łodzi " }),
    ).toEqual({ success: true, data: { id: expect.any(String) } });
    expect(await saveFollowUpReasonCommand({ name: "Foreign" })).toMatchObject({
      success: true,
    });

    expect(await storedReasons(world.orgA)).toEqual([
      "Decyzja w Łodzi",
      "Foreign",
      "No answer",
    ]);
    expect(await storedReasons(world.orgB)).toEqual(["Foreign"]);
  });

  it("renames one, keeps the others and frees the old name", async () => {
    await seedReason(world.orgA, "Quote sent");

    expect(
      await saveFollowUpReasonCommand({ id: noAnswer, name: "Silence" }),
    ).toEqual({ success: true, data: { id: noAnswer } });

    expect(await storedReasons(world.orgA)).toEqual(["Quote sent", "Silence"]);
    expect(await saveFollowUpReasonCommand({ name: "SILENCE" })).toEqual(
      REASON_NAME_TAKEN,
    );
    expect(
      await saveFollowUpReasonCommand({ name: "no answer" }),
    ).toMatchObject({ success: true });
  });

  it("sends an event with only the id and writes one entry of the log", async () => {
    const { data } = await saveFollowUpReasonCommand({ name: "Secret one" });
    await saveFollowUpReasonCommand({ id: noAnswer, name: "Secret two" });

    expect(received).toEqual([
      expect.objectContaining({
        name: "contacts.follow-up-reason-saved",
        organizationId: world.orgA,
        actorUserId: world.olga.id,
        payload: { reasonId: data?.id },
      }),
      expect.objectContaining({
        name: "contacts.follow-up-reason-saved",
        payload: { reasonId: noAnswer },
      }),
    ]);
    expect(audits).toMatchObject([
      {
        action: "contacts.follow-up-reason-saved",
        entityType: "contacts.follow-up-reason",
        entityId: data?.id,
      },
      { entityId: noAnswer },
    ]);
    expect(JSON.stringify([received, audits])).not.toContain("Secret");
  });

  it.each(["No answer", "no answer", " NO ANSWER "])(
    "is refused for the taken name %j",
    async (name) => {
      const other = await seedReason(world.orgA, "Quote sent");

      await expectRefused(
        () => saveFollowUpReasonCommand({ name }),
        REASON_NAME_TAKEN,
      );
      await expectRefused(
        () => saveFollowUpReasonCommand({ id: other, name }),
        REASON_NAME_TAKEN,
      );
    },
  );

  it("compares also letters outside of English, in both ways of writing them", async () => {
    await saveFollowUpReasonCommand({ name: "Próśba" });

    for (const name of ["PRÓŚBA", "Pro\u0301s\u0301ba"]) {
      expect(await saveFollowUpReasonCommand({ name })).toEqual(
        REASON_NAME_TAKEN,
      );
    }
  });

  it("lets a reason change the size of its own letters", async () => {
    expect(
      await saveFollowUpReasonCommand({ id: noAnswer, name: "NO ANSWER" }),
    ).toEqual({ success: true, data: { id: noAnswer } });
    expect(await storedReasons(world.orgA)).toEqual(["NO ANSWER"]);
  });

  it("twice at the same moment saves one", async () => {
    const results = await Promise.all([
      saveFollowUpReasonCommand({ name: "Quote sent" }),
      saveFollowUpReasonCommand({ name: "quote sent" }),
    ]);

    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toEqual([
      REASON_NAME_TAKEN,
    ]);
    expect(await storedReasons(world.orgA)).toHaveLength(2);
    expect(received).toHaveLength(1);
  });

  it("does not find a foreign or an unknown reason", async () => {
    for (const id of [foreign, UNKNOWN_ID]) {
      await expectRefused(
        () => saveFollowUpReasonCommand({ id, name: "Quote sent" }),
        REASON_NOT_FOUND,
      );
    }
  });

  it.each([
    [undefined],
    [{}],
    [{ name: "  " }],
    [{ name: "x".repeat(61) }],
    [{ name: "a\u0000b" }],
    [{ id: "no-answer", name: "Quote sent" }],
    [{ name: "Quote sent", organizationId: UNKNOWN_ID }],
  ])("is refused with the input %j", async (input) => {
    await expectRefused(() => saveFollowUpReasonCommand(input), INVALID_INPUT);
  });

  it("is refused by the database", async () => {
    await refuseWrites("contact_follow_up_reasons");

    await expectRefused(
      () => saveFollowUpReasonCommand({ name: "Quote sent" }),
      SAVE_FAILED,
    );
    await expectRefused(
      () => saveFollowUpReasonCommand({ id: noAnswer, name: "Quote sent" }),
      SAVE_FAILED,
    );
  });
});

describe("adding the usual reasons", () => {
  it("skips a name already there and leaves it as it was written", async () => {
    await saveFollowUpReasonCommand({ id: noAnswer, name: "NO answer" });
    forgetTraces();

    expect(await addFollowUpReasonsCommand({ names: USUAL })).toEqual({
      success: true,
      data: { added: 3 },
    });

    expect(await storedReasons(world.orgA)).toEqual([
      "Asked to call later",
      "Decision pending",
      "NO answer",
      "Quote sent",
    ]);
    expect(await storedReasons(world.orgB)).toEqual(["Foreign"]);
  });

  it("sends one event for each one that it adds", async () => {
    await addFollowUpReasonsCommand({ names: USUAL });

    const rows = await prisma.followUpReason.findMany({
      where: { organizationId: world.orgA, id: { not: noAnswer } },
      select: { id: true },
    });
    const ids = rows.map(({ id }) => id);
    expect(ids).toHaveLength(3);
    expect(received).toHaveLength(3);
    expect(audits).toHaveLength(3);
    for (const entityId of ids) {
      expect(audits).toContainEqual(
        expect.objectContaining({
          action: "contacts.follow-up-reason-saved",
          entityId,
        }),
      );
      expect(received).toContainEqual(
        expect.objectContaining({ payload: { reasonId: entityId } }),
      );
    }
  });

  it("with names that are all there adds nothing and sends nothing", async () => {
    await expectRefused(
      () => addFollowUpReasonsCommand({ names: ["no ANSWER", "No answer"] }),
      { success: true, data: { added: 0 } },
    );
  });

  it("adds a name repeated in the input once", async () => {
    expect(
      await addFollowUpReasonsCommand({
        names: ["Quote sent", " quote SENT ", "Quote sent", "Late"],
      }),
    ).toEqual({ success: true, data: { added: 2 } });

    expect(await storedReasons(world.orgA)).toEqual([
      "Late",
      "No answer",
      expect.stringMatching(/^quote sent$/i),
    ]);
    expect(received).toHaveLength(2);
  });

  it("does not count the names of another organization", async () => {
    expect(await addFollowUpReasonsCommand({ names: ["Foreign"] })).toEqual({
      success: true,
      data: { added: 1 },
    });
  });

  it("by two people at the same moment adds each one once", async () => {
    const results = await Promise.all([
      addFollowUpReasonsCommand({ names: USUAL }),
      addFollowUpReasonsCommand({ names: USUAL }),
    ]);

    expect(results.map(({ success }) => success)).toEqual([true, true]);
    expect(
      (results[0]?.data?.added ?? 0) + (results[1]?.data?.added ?? 0),
    ).toBe(3);
    expect(await storedReasons(world.orgA)).toHaveLength(4);
    expect(received).toHaveLength(3);
  });

  it.each([
    [undefined],
    [{ names: [] }],
    [{ names: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"] }],
    [{ names: ["Quote sent", " "] }],
    [{ names: ["Quote sent", "x".repeat(61)] }],
    [{ names: "Quote sent" }],
    [{ names: ["Quote sent"], id: UNKNOWN_ID }],
  ])("is refused with the input %j", async (input) => {
    await expectRefused(() => addFollowUpReasonsCommand(input), INVALID_INPUT);
  });

  it("is refused by the database, and then none is added", async () => {
    await refuseWrites("contact_follow_up_reasons", "INSERT");

    await expectRefused(
      () => addFollowUpReasonsCommand({ names: USUAL }),
      SAVE_FAILED,
    );
  });
});

describe("the right to change reasons", () => {
  it("is not given to a member, and an admin has it", async () => {
    const calls = [
      () => saveFollowUpReasonCommand({ name: "Quote sent" }),
      () => addFollowUpReasonsCommand({ names: ["Late"] }),
      () => deleteFollowUpReasonCommand({ id: noAnswer }),
    ];
    await signInAs(world.marek, world.orgA);
    for (const call of calls) {
      await expectRefused(call, DENIED);
    }

    await giveRole(world.marek, world.orgA, "admin");
    for (const call of calls) {
      expect(await call()).toMatchObject({ success: true });
    }
  });
});
