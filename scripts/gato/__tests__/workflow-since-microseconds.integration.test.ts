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
import { prisma } from "@/shared/lib/prisma";

const status = { labelKey: "status", badge: "outline" } as const;

const eventWorkflow = defineWorkflow({
  key: "requests.event",
  model: "WebhookEvent",
  field: "type",
  since: "occurredAt",
  initial: "draft",
  statuses: { draft: status, submitted: status },
  transitions: {
    submit: {
      from: ["draft"],
      to: "submitted",
      permission: null,
      labelKey: "transition-submit",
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

describe("a since date with microseconds, written by SQL", () => {
  it.each([
    "2027-01-05T08:00:00.123456Z",
    "2027-01-05T08:00:00.123999Z",
    "2027-01-05T08:00:00.999999Z",
  ])("%s does not stop the transition", async (since) => {
    const { id } = await prisma.webhookEvent.create({
      data: {
        organizationId: world.orgA,
        type: "draft",
        occurredAt: new Date("2027-01-01T00:00:00.000Z"),
      },
      select: { id: true },
    });
    await prisma.$executeRaw`
      UPDATE webhook_events SET occurred_at = ${since}::text::timestamptz
       WHERE id = ${id}::uuid`;
    const stored = await prisma.$queryRaw`
      SELECT date_part('microseconds', occurred_at)::int % 1000 > 0 AS "hasMicroseconds"
        FROM webhook_events
       WHERE id = ${id}::uuid`;
    expect(stored).toEqual([{ hasMicroseconds: true }]);

    const anna = contextOf(world.anna, world.orgA);
    await inRequestOf(anna, () =>
      prisma.$transaction((tx) =>
        applyTransition(tx, eventWorkflow, anna, {
          recordId: id,
          transition: "submit",
          from: "draft",
        }),
      ),
    );

    expect(
      await prisma.webhookEvent.findMany({
        where: { organizationId: world.orgA },
        select: { id: true, type: true },
      }),
    ).toEqual([{ id, type: "submitted" }]);
  });
});
