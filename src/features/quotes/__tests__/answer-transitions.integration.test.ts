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
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { applyTransition, externalActor } from "@/features/workflows/api";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { quoteWorkflow } from "../quote-workflow";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { getStatusChangesQuery } from "../services/queries/get-status-changes-query";
import { seedShared, type SharedQuote } from "./answer-fixture";
import {
  createApprovalWorld,
  expectNothingMoves,
  seedPending,
  type ApprovalWorld,
} from "./approval-fixture";
import {
  forgetQuoteTraces,
  INVALID_INPUT,
  NOW,
  recordQuoteTraces,
  SAVED_VERSION,
  signInAs,
} from "./quotes-fixture";
import { seedApproved } from "./send-fixture";

let world: ApprovalWorld;

beforeAll(recordQuoteTraces);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  forgetQuoteTraces();
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

type Actor = Parameters<typeof applyTransition>[2];

async function codeOf(
  actor: Actor,
  recordId: string,
  transition: string,
  from: string,
): Promise<unknown> {
  return runInRequestOrganization({ organizationId: world.orgA }, () =>
    prisma
      .$transaction((tx) =>
        applyTransition(tx, quoteWorkflow, actor, {
          recordId,
          transition,
          from,
        }),
      )
      .then(
        () => "done",
        (error: { code?: string }) => error.code,
      ),
  );
}

describe("a person from outside", () => {
  it.each([
    ["send", "approved"],
    ["approve", "pending_approval"],
    ["record-acceptance", "sent"],
    ["record-rejection", "sent"],
    ["supersede", "sent"],
    ["expire", "sent"],
  ])("cannot %s a version", async (transition, from) => {
    const { versionId } = await {
      approved: () => seedApproved(world),
      pending_approval: () => seedPending(world),
      sent: () => seedShared(world),
    }[from as "approved" | "pending_approval" | "sent"]();
    const actor = externalActor({ organizationId: world.orgA });

    await expectNothingMoves(
      async () => ({ code: await codeOf(actor, versionId, transition, from) }),
      { code: "workflows.transition-not-allowed" },
    );
  });
});

describe("a signed-in person", () => {
  it.each(["accept", "reject", "expire"])(
    "cannot %s a version, also as an owner or in service mode",
    async (transition) => {
      const { versionId } = await seedShared(world);

      for (const person of [world.marek, world.olga, world.support]) {
        await signInAs(person, world.orgA);
        const context = await getOrgContext();
        await expectNothingMoves(
          async () => ({
            code: await codeOf(context, versionId, transition, "sent"),
          }),
          { code: "workflows.transition-not-allowed" },
        );
      }
    },
  );

  it.each([
    "accept",
    "reject",
    "record-acceptance",
    "record-rejection",
    "supersede",
    "expire",
    "send",
  ])("cannot use %s through the change of a status", async (transition) => {
    const { versionId } = await seedShared(world);
    await signInAs(world.olga, world.orgA);

    await expectNothingMoves(
      () =>
        changeStatusCommand({
          recordId: versionId,
          transition,
          from: "sent",
          version: SAVED_VERSION,
        }),
      INVALID_INPUT,
    );
  });

  it.each(["marek", "olga", "support"] as const)(
    "is offered no answer for a sent version: %s",
    async (name) => {
      const quote: SharedQuote = await seedShared(world);
      await signInAs(world[name], world.orgA);

      expect(await getStatusChangesQuery(quote.id)).toEqual([]);
    },
  );
});
