import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import {
  contextOf,
  createWorld,
  inRequestOf,
  type World,
} from "@/features/workflows/__tests__/transition-world-fixture";
import { applyTransition } from "@/features/workflows/api";
import { defineWorkflow } from "@/features/workflows/define-workflow";
import { approvalRound } from "@/features/workflows/services/approval-round";
import { prisma } from "@/shared/lib/prisma";

const status = { labelKey: "status", badge: "outline" } as const;

const eventWorkflow = defineWorkflow({
  key: "requests.approved-event",
  model: "WebhookEvent",
  field: "type",
  since: "occurredAt",
  initial: "submitted",
  statuses: { submitted: status, approved: status },
  transitions: {
    approve: {
      from: ["submitted"],
      to: "approved",
      permission: null,
      labelKey: "transition-approve",
      approvals: {
        covers: ["dataBytes"],
        needs: () => [
          "organizations.manage-settings",
          "organizations.manage-settings",
        ],
      },
    },
  },
});

let world: World;

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("two approvals of a record with microseconds in since", () => {
  it.each(["2027-03-01T10:00:00.123456Z", "2027-03-01T10:00:00.999999Z"])(
    "%s approve it",
    async (since) => {
      const { id } = await prisma.webhookEvent.create({
        data: {
          organizationId: world.orgA,
          type: "submitted",
          dataBytes: 12_000,
          occurredAt: new Date("2027-01-01T00:00:00.000Z"),
        },
        select: { id: true },
      });
      await prisma.$executeRaw`
        UPDATE webhook_events SET occurred_at = ${since}::text::timestamptz
         WHERE id = ${id}::uuid`;
      expect(
        await prisma.$queryRaw`
          SELECT date_part('microseconds', occurred_at)::int % 1000 > 0 AS "hasMicroseconds"
            FROM webhook_events
           WHERE id = ${id}::uuid`,
      ).toEqual([{ hasMicroseconds: true }]);
      const record = await prisma.webhookEvent.findFirstOrThrow({
        where: { id, organizationId: world.orgA },
      });
      const { round } = approvalRound(eventWorkflow, "approve", record);
      const approveAs = (userId: string) => {
        const person = contextOf(userId, world.orgA);
        return inRequestOf(person, () =>
          prisma.$transaction((tx) =>
            applyTransition(tx, eventWorkflow, person, {
              recordId: id,
              transition: "approve",
              from: "submitted",
              round,
            }),
          ),
        );
      };

      await expect(approveAs(world.anna)).resolves.toMatchObject({
        to: "submitted",
      });
      await expect(approveAs(world.basia)).resolves.toMatchObject({
        to: "approved",
      });
    },
  );
});
