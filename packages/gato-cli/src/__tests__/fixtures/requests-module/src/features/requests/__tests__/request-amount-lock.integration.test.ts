import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingThatRedirects,
);

import { applyTransition } from "@/features/workflows/api";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { prisma } from "@/shared/lib/prisma";
import {
  runInRequestOrganization,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import { requestWorkflow } from "../request-workflow";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import { updateRequestCommand } from "../services/commands/update-request-command";
import {
  approvalOf,
  createWorld,
  seedRequest,
  signInAs,
  waitForBlockedQueries,
  type World,
} from "./requests-fixture";

const VERSION = "2026-03-01T10:00:00.123Z";

const AMOUNT_LOCKED = {
  success: false,
  code: "requests.amount-locked",
  error: "The amount cannot change after approval",
};

let world: World;

async function requestIn(
  status: string,
  organizationId = world.orgA,
): Promise<string> {
  const id = await seedRequest({
    organizationId,
    number: "REQ/1/03/2026",
    title: "Desk",
    amount: 500,
    status,
    createdById: world.basia.id,
  });
  await withoutTenantScope(
    "test seed",
    () =>
      prisma.$executeRaw`UPDATE requests SET updated_at = ${VERSION}::timestamptz WHERE id = ${id}::uuid`,
  );
  return id;
}

function stored(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.request.findUniqueOrThrow({
      where: { id },
      select: { title: true, amount: true, status: true },
    }),
  );
}

beforeEach(async () => {
  world = await createWorld();
  await signInAs(world.anna, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each(["approved", "cancelled"])(
  "a request in the status %s",
  (status) => {
    it("refuses another amount and saves nothing of the change", async () => {
      const id = await requestIn(status);

      expect(
        await updateRequestCommand({
          id,
          title: "Table",
          amount: 501,
          version: VERSION,
        }),
      ).toEqual(AMOUNT_LOCKED);
      expect(await stored(id)).toEqual({ title: "Desk", amount: 500, status });
    });

    it.each([
      ["the same amount", { amount: 500 }],
      ["no amount", {}],
    ])("saves another title with %s", async (_kind, input) => {
      const id = await requestIn(status);

      expect(
        await updateRequestCommand({
          id,
          title: "Table",
          version: VERSION,
          ...input,
        }),
      ).toMatchObject({ success: true });
      expect(await stored(id)).toEqual({ title: "Table", amount: 500, status });
    });
  },
);

describe("a request before its approval", () => {
  it.each(["draft", "submitted"])(
    "takes another amount in the status %s",
    async (status) => {
      const id = await requestIn(status);

      expect(
        await updateRequestCommand({
          id,
          title: "Desk",
          amount: 501,
          version: VERSION,
        }),
      ).toMatchObject({ success: true });
      expect(await stored(id)).toEqual({ title: "Desk", amount: 501, status });
    },
  );
});

describe("an approved request of another organization", () => {
  it("is not found, and the answer does not say that it is approved", async () => {
    const id = await requestIn("approved", world.orgB);

    expect(
      await updateRequestCommand({
        id,
        title: "Table",
        amount: 501,
        version: VERSION,
      }),
    ).toMatchObject({ success: false, code: "core.record-not-found" });
    expect(await stored(id)).toMatchObject({ title: "Desk", amount: 500 });
  });
});

describe("an approval and a new amount at the same moment", () => {
  // WHY: the old updated_at is written back, so that the version alone cannot refuse the save.
  it("refuses the amount when the approval is first", async () => {
    const id = await requestIn("submitted");
    const context = await getOrgContext();
    const approval = await approvalOf(id);

    const { saving } = await prisma.$transaction(
      async (tx) => {
        await runInRequestOrganization(context, () =>
          applyTransition(tx, requestWorkflow, context, approval),
        );
        await withoutTenantScope(
          "test seed",
          () =>
            tx.$executeRaw`UPDATE requests SET updated_at = ${VERSION}::timestamptz WHERE id = ${id}::uuid`,
        );
        const started = updateRequestCommand({
          id,
          title: "Table",
          amount: 90_000,
          version: VERSION,
        });
        await waitForBlockedQueries(1);
        return { saving: started };
      },
      { timeout: 20_000 },
    );
    const { success, code } = await saving;

    expect(success).toBe(false);
    expect(["requests.amount-locked", "core.record-changed"]).toContain(code);
    expect(await stored(id)).toEqual({
      title: "Desk",
      amount: 500,
      status: "approved",
    });
  });

  it("refuses the approval when the amount is first", async () => {
    const id = await requestIn("submitted");
    const approval = await approvalOf(id);

    const { saving, approving } = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT id FROM requests WHERE id = ${id}::uuid FOR UPDATE`;
        const save = updateRequestCommand({
          id,
          title: "Desk",
          amount: 90_000,
          version: VERSION,
        });
        await waitForBlockedQueries(1);
        const approve = transitionRequestCommand(approval);
        await waitForBlockedQueries(2);
        return { saving: save, approving: approve };
      },
      { timeout: 20_000 },
    );

    expect(await saving).toMatchObject({ success: true });
    expect(await approving).toMatchObject({
      success: false,
      code: "workflows.record-changed",
    });
    expect(await stored(id)).toEqual({
      title: "Desk",
      amount: 90_000,
      status: "submitted",
    });
  });
});
