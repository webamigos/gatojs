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

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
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
import { updateDraftCommand } from "../services/commands/update-draft-command";
import {
  aboveTheLimit,
  APPROVAL_NOT_NEEDED,
  change,
  createApprovalWorld,
  expectNothingMoves,
  IMPERSONATION_BLOCKED,
  NOT_ALLOWED,
  NOT_AUTHOR,
  OWN_APPROVAL,
  REASON_REQUIRED,
  ROUND_CHANGED,
  roundOnPage,
  seedDraft,
  seedPending,
  STATUS_CHANGED,
  storedVersion,
  versionOnPage,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  confirmationOf,
  CONFIRMATION_REQUIRED,
  DENIED,
  forgetQuoteTraces,
  INVALID_INPUT,
  NOT_FOUND,
  NOW,
  quoteInput,
  RECORD_CHANGED,
  recordQuoteTraces,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedQuote,
  sentEvents,
  signInAs,
  signOut,
  UNKNOWN_ID,
} from "./quotes-fixture";

const TRANSITIONS = [
  ["confirm", "draft"],
  ["submit", "draft"],
  ["approve", "pending_approval"],
  ["return", "pending_approval"],
  ["withdraw", "pending_approval"],
  ["reopen", "approved"],
] as const;

let world: ApprovalWorld;

const at = (time: string) => vi.setSystemTime(new Date(`2027-03-01T${time}Z`));

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function seedIn(status: (typeof TRANSITIONS)[number][1]) {
  const content =
    status === "approved" ? withinTheLimit(world) : aboveTheLimit(world);
  return status === "pending_approval"
    ? seedPending(world)
    : seedDraft(world, content, { status });
}

describe("an approval of an own quote", () => {
  it.each(["createdById", "submittedById"] as const)(
    "is refused for the person who is only its %s",
    async (field) => {
      await signInAs(world.teresa, world.orgA);
      const quote = await seedPending(world, { [field]: world.hanna.id });
      await signInAs(world.arek, world.orgA);
      const round = await roundOnPage(quote);
      expect(round).toEqual(expect.any(String));
      await signInAs(world.hanna, world.orgA);

      await expectNothingMoves(
        () => change(quote, "approve", { round }),
        OWN_APPROVAL,
      );
    },
  );

  it("is refused also for the owner of the organization", async () => {
    const quote = await seedPending(world, { createdById: world.olga.id });
    await signInAs(world.hanna, world.orgA);
    const round = await roundOnPage(quote);
    await signInAs(world.olga, world.orgA);

    await expectNothingMoves(
      () => change(quote, "approve", { round }),
      OWN_APPROVAL,
    );
  });
});

describe("a change that the person may not make", () => {
  it.each([
    ["approve", {}],
    ["return", { reason: "No" }],
  ] as const)("%s is refused for a salesperson", async (transition, fields) => {
    const quote = await seedPending(world, { createdById: world.teresa.id });
    await signInAs(world.hanna, world.orgA);
    const round = await roundOnPage(quote);
    await signInAs(world.marek, world.orgA);

    await expectNothingMoves(
      () => change(quote, transition, { ...fields, round }),
      DENIED,
    );
  });

  it("withdraw is refused for a person who is not the author, also for an approver", async () => {
    const quote = await seedPending(world);
    for (const person of [world.teresa, world.hanna, world.olga]) {
      await signInAs(person, world.orgA);
      await expectNothingMoves(() => change(quote, "withdraw"), NOT_AUTHOR);
    }
  });

  it("withdraw is refused when the accounts of both authors are deleted", async () => {
    const quote = await seedPending(world, {
      createdById: null,
      submittedById: null,
    });

    await expectNothingMoves(() => change(quote, "withdraw"), NOT_AUTHOR);
  });
});

describe("a change that does not fit the quote", () => {
  it("submit is refused without a reason for an approval", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));

    await expectNothingMoves(
      () => change(quote, "submit"),
      APPROVAL_NOT_NEEDED,
    );
  });

  it.each([undefined, "", "   "])(
    "return is refused with the reason %j",
    async (reason) => {
      const quote = await seedPending(world);
      await signInAs(world.hanna, world.orgA);

      await expectNothingMoves(
        () => change(quote, "return", { reason }),
        REASON_REQUIRED,
      );
    },
  );

  it.each(["draft", "sent", "accepted", "rejected", "expired", "superseded"])(
    "reopen is refused for a version that is %s",
    async (status) => {
      const quote = await seedDraft(world, withinTheLimit(world), { status });

      await expectNothingMoves(
        () => change(quote, "reopen", { from: status }),
        NOT_ALLOWED,
      );
      await expectNothingMoves(() => change(quote, "reopen"), STATUS_CHANGED);
    },
  );

  it("is not found for an archived quote, an unknown one and the id of the quote", async () => {
    const quote = await seedQuote(world.orgA, world.own, "Q/9/2027", {
      quote: { archivedAt: SAVED_AT },
      version: withinTheLimit(world).version,
      items: withinTheLimit(world).items,
    });

    await expectNothingMoves(() => change(quote, "confirm"), NOT_FOUND);
    for (const recordId of [UNKNOWN_ID, quote.id]) {
      await expectNothingMoves(
        () => change(quote, "confirm", { recordId }),
        NOT_FOUND,
      );
    }
  });

  it.each([
    { transition: "send" },
    { transition: "accept" },
    { transition: "expire" },
    { transition: "toString" },
    { version: undefined },
    { version: "yesterday" },
    { from: undefined },
    { recordId: "1" },
    { reason: 5 },
    { round: "x".repeat(65) },
  ])("is refused with the input %j", async (fields) => {
    const quote = await seedDraft(world, withinTheLimit(world));

    await expectNothingMoves(
      () => change(quote, "confirm", fields),
      INVALID_INPUT,
    );
  });
});

describe("a page that is out of date", () => {
  it.each(["2027-03-01T08:59:59.999Z", "2027-03-01T09:00:00.001Z"])(
    "does not confirm or submit a draft with the version %s",
    async (version) => {
      const clean = await seedDraft(world, withinTheLimit(world));
      const large = await seedDraft(
        world,
        aboveTheLimit(world),
        {},
        "Q/2/2027",
      );

      await expectNothingMoves(
        () => change(clean, "confirm", { version }),
        RECORD_CHANGED,
      );
      await expectNothingMoves(
        () => change(large, "submit", { version }),
        RECORD_CHANGED,
      );
    },
  );

  it.each([
    ["changed and submitted again", "15"],
    ["submitted again with the same amounts", "10.01"],
  ])(
    "does not approve a quote that was withdrawn, %s",
    async (_name, discountPercent) => {
      const quote = await seedPending(world);
      await signInAs(world.hanna, world.orgA);
      const round = await roundOnPage(quote);
      const version = await versionOnPage(quote.versionId);
      await signInAs(world.marek, world.orgA);
      at("10:01:00");
      expect(await change(quote, "withdraw")).toMatchObject({ success: true });
      expect(
        await updateDraftCommand({
          ...quoteInput(world.own, {
            validUntil: "2027-03-20",
            items: [
              { variantId: world.goods.x, quantity: "1", discountPercent },
            ],
          }),
          versionId: quote.versionId,
          version: await versionOnPage(quote.versionId),
        }),
      ).toEqual({ success: true });
      at("10:02:00");
      expect(await change(quote, "submit")).toMatchObject({ success: true });
      forgetQuoteTraces();
      await signInAs(world.hanna, world.orgA);

      const answer = await change(quote, "approve", { round, version });

      expect(answer.success).toBe(false);
      expect(["workflows.record-changed", "core.record-changed"]).toContain(
        answer.code,
      );
      expect(await storedVersion(quote.versionId)).toMatchObject({
        status: "pending_approval",
      });
      expect(sentEvents()).toEqual([]);
      await expectNothingMoves(
        () => change(quote, "approve", { round }),
        ROUND_CHANGED,
      );
    },
  );

  it("does not approve without the round that the page shows", async () => {
    const quote = await seedPending(world);
    await signInAs(world.hanna, world.orgA);

    await expectNothingMoves(() => change(quote, "approve"), ROUND_CHANGED);
    await expectNothingMoves(
      () => change(quote, "approve", { round: "0".repeat(64) }),
      ROUND_CHANGED,
    );
  });
});

describe.each(TRANSITIONS)("%s", (transition, status) => {
  it("of a quote of another organization is not found", async () => {
    const quote = await seedIn(status);
    await signInAs(world.celina, world.orgB);

    await expectNothingMoves(
      () => change(quote, transition, { reason: "No" }),
      NOT_FOUND,
    );
  });

  it("is not for a visitor without a session", async () => {
    const quote = await seedIn(status);
    signOut();

    await expect(change(quote, transition)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
    expect(await storedVersion(quote.versionId)).toMatchObject({
      status,
      updatedAt: SAVED_AT,
    });
  });

  it("in service mode needs the confirmation of this organization", async () => {
    const quote = await seedIn(status);
    await signInAs(world.support, world.orgA);

    for (const confirmation of [undefined, confirmationOf(world.orgB)]) {
      await expectNothingMoves(
        () => change(quote, transition, { reason: "No" }, confirmation),
        CONFIRMATION_REQUIRED,
      );
    }
  });
});

describe("an impersonated session", () => {
  it("cannot approve, and the quote waits", async () => {
    const quote = await seedPending(world);
    await signInAs(world.hanna, world.orgA);
    const round = await roundOnPage(quote);
    await signInAs(world.hanna, world.orgA, world.support.id);

    await expectNothingMoves(
      () => change(quote, "approve", { round }),
      IMPERSONATION_BLOCKED,
    );
  });
});
