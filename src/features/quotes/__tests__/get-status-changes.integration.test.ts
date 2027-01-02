import {
  afterAll,
  afterEach,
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

import { getWaitingQuery } from "@/features/workflows/server";
import { prisma } from "@/shared/lib/prisma";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import {
  aboveTheLimit,
  createApprovalWorld,
  seedDraft,
  seedPending,
  withinTheLimit,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  NOW,
  REDIRECT_TO_SIGN_IN,
  SAVED_AT,
  seedQuote,
  signInAs,
  signOut,
  UNKNOWN_ID,
} from "./quotes-fixture";

let world: ApprovalWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await signInAs(world.marek, world.orgA);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function offered(quoteId: string): Promise<string[]> {
  return (await getStatusChangesQuery(quoteId)).map(({ name }) => name);
}

describe("the changes offered for a quote", () => {
  it("are to confirm a draft without reasons, or to submit one with them", async () => {
    const clean = await seedDraft(world, withinTheLimit(world));
    const large = await seedDraft(world, aboveTheLimit(world), {}, "Q/2/2027");

    expect(await getStatusChangesQuery(clean.id)).toEqual([
      {
        name: "confirm",
        to: "approved",
        label: "Confirm",
        reason: null,
        destructive: false,
      },
    ]);
    expect(await getStatusChangesQuery(large.id)).toMatchObject([
      { name: "submit", to: "pending_approval", label: "Send for approval" },
    ]);
  });

  it("are to withdraw for the author, and to approve or return for an approver", async () => {
    const quote = await seedPending(world);
    expect(await offered(quote.id)).toEqual(["withdraw"]);

    await signInAs(world.teresa, world.orgA);
    expect(await offered(quote.id)).toEqual([]);

    await signInAs(world.hanna, world.orgA);
    expect(await getStatusChangesQuery(quote.id)).toMatchObject([
      {
        name: "approve",
        label: "Approve",
        approval: { given: 0, needed: 1, round: expect.any(String) },
      },
      { name: "return", label: "Return to the author", reason: "required" },
    ]);
  });

  it.each(["createdById", "submittedById"] as const)(
    "are not to approve for an approver who is the %s",
    async (field) => {
      const quote = await seedPending(world, { [field]: world.hanna.id });
      await signInAs(world.hanna, world.orgA);

      expect(await offered(quote.id)).toEqual(["return", "withdraw"]);
    },
  );

  it("are not to approve in an impersonated session", async () => {
    const quote = await seedPending(world);
    await signInAs(world.hanna, world.orgA, world.support.id);

    expect(await offered(quote.id)).toEqual(["return"]);
  });

  it.each([
    ["approved", ["reopen"]],
    ["sent", []],
    ["accepted", []],
    ["rejected", []],
    ["expired", []],
    ["superseded", []],
  ])("for a version that is %s are %j", async (status, names) => {
    const quote = await seedDraft(world, withinTheLimit(world), { status });

    expect(await offered(quote.id)).toEqual(names);
  });

  it("are none for an archived, unknown or foreign quote", async () => {
    const archived = await seedQuote(world.orgA, world.own, "Q/3/2027", {
      quote: { archivedAt: SAVED_AT },
    });
    const foreign = await seedQuote(world.orgB, world.foreign, "Q/3/2027");

    for (const id of [archived.id, foreign.id, UNKNOWN_ID, "new", ""]) {
      expect(await offered(id)).toEqual([]);
    }
  });

  it("are not for a visitor without a session", async () => {
    const quote = await seedDraft(world, withinTheLimit(world));
    signOut();

    await expect(getStatusChangesQuery(quote.id)).rejects.toMatchObject(
      REDIRECT_TO_SIGN_IN,
    );
  });
});

describe("the list of what waits for a person", () => {
  it("has a submitted quote only for an approver who is not its author", async () => {
    const quote = await seedPending(world);
    await seedPending(world, { createdById: world.hanna.id }, "Q/2/2027");
    await seedDraft(world, aboveTheLimit(world), {}, "Q/3/2027");

    await signInAs(world.hanna, world.orgA);
    expect(await getWaitingQuery()).toMatchObject({
      rows: [
        {
          workflow: "quotes.version",
          recordId: quote.versionId,
          kind: "Quotes",
          label: "Q/1/2027",
          href: `/quotes/${quote.id}`,
        },
      ],
      incomplete: false,
    });

    await signInAs(world.marek, world.orgA);
    expect(await getWaitingQuery()).toMatchObject({ rows: [] });
    await signInAs(world.celina, world.orgB);
    expect(await getWaitingQuery()).toMatchObject({ rows: [] });
  });
});
