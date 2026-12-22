import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/shared/lib/auth", () => ({ auth: { api: {} } }));

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  seedEndpoint,
  seedWorld,
  type World,
} from "../../__tests__/webhooks-world-fixture";

const EVENT_ID = "0190a000-0000-7000-8000-000000000001";
const UUID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let world: World;

async function seedLog(organizationId: string, endpointId: string) {
  await prisma.webhookEvent.create({
    data: {
      id: EVENT_ID,
      organizationId,
      type: "organizations.member-added",
      occurredAt: new Date("2026-12-19T10:00:00.000Z"),
      data: { memberId: "m-1" },
    },
  });
  const delivery = await prisma.webhookDelivery.create({
    data: {
      organizationId,
      endpointId,
      eventId: EVENT_ID,
      sequence: 0,
      status: "pending",
      attempts: 1,
    },
    select: { id: true },
  });
  const attempt = await prisma.webhookAttempt.create({
    data: {
      organizationId,
      deliveryId: delivery.id,
      number: 1,
      startedAt: new Date("2026-12-19T10:00:01.000Z"),
      durationMs: 120,
      statusCode: 500,
    },
    select: { id: true },
  });
  return { deliveryId: delivery.id, attemptId: attempt.id };
}

async function logCounts(organizationId: string) {
  return {
    endpoints: await prisma.webhookEndpoint.count({
      where: { organizationId },
    }),
    events: await prisma.webhookEvent.count({ where: { organizationId } }),
    deliveries: await prisma.webhookDelivery.count({
      where: { organizationId },
    }),
    attempts: await prisma.webhookAttempt.count({ where: { organizationId } }),
  };
}

beforeEach(async () => {
  await resetDatabase();
  world = await seedWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhook models on a real database", () => {
  it("gives endpoints, deliveries and attempts UUIDv7 ids", async () => {
    const endpoint = await seedEndpoint(world.orgA.id);
    const { deliveryId, attemptId } = await seedLog(world.orgA.id, endpoint.id);

    expect(endpoint.id).toMatch(UUID_V7);
    expect(deliveryId).toMatch(UUID_V7);
    expect(attemptId).toMatch(UUID_V7);
  });

  it("refuses a second delivery of one event to one endpoint with the same sequence", async () => {
    const endpoint = await seedEndpoint(world.orgA.id);
    await seedLog(world.orgA.id, endpoint.id);
    const delivery = {
      organizationId: world.orgA.id,
      endpointId: endpoint.id,
      eventId: EVENT_ID,
      status: "pending",
      attempts: 0,
    };

    await expect(
      prisma.webhookDelivery.create({ data: { ...delivery, sequence: 0 } }),
    ).rejects.toMatchObject({ code: "P2002" });
    await prisma.webhookDelivery.create({ data: { ...delivery, sequence: 1 } });

    expect((await logCounts(world.orgA.id)).deliveries).toBe(2);
  });

  it("removing a user keeps the endpoints and deliveries they created, without a creator", async () => {
    const { id: removedCreator } = await seedEndpoint(world.orgA.id, {
      createdById: world.adam.id,
    });
    const { id: keptCreator } = await seedEndpoint(world.orgA.id, {
      createdById: world.alice.id,
    });
    const delivery = {
      organizationId: world.orgA.id,
      endpointId: keptCreator,
      status: "succeeded",
      attempts: 1,
    };
    const { id: deliveryOfRemoved } = await prisma.webhookDelivery.create({
      data: { ...delivery, sequence: 0, createdById: world.adam.id },
      select: { id: true },
    });
    const { id: deliveryOfKept } = await prisma.webhookDelivery.create({
      data: { ...delivery, sequence: 1, createdById: world.alice.id },
      select: { id: true },
    });

    await prisma.user.delete({ where: { id: world.adam.id } });

    expect(
      await prisma.webhookEndpoint.findMany({
        where: { organizationId: world.orgA.id },
        select: { id: true, createdById: true },
        orderBy: { id: "asc" },
      }),
    ).toEqual([
      { id: removedCreator, createdById: null },
      { id: keptCreator, createdById: world.alice.id },
    ]);
    expect(
      await prisma.webhookDelivery.findMany({
        where: { organizationId: world.orgA.id },
        select: { id: true, createdById: true },
        orderBy: { sequence: "asc" },
      }),
    ).toEqual([
      { id: deliveryOfRemoved, createdById: null },
      { id: deliveryOfKept, createdById: world.alice.id },
    ]);
  });

  it("refuses an endpoint and a delivery of a creator who does not exist", async () => {
    const nobody = "0190a000-0000-7000-8000-00000000dead";
    const { id } = await seedEndpoint(world.orgA.id);

    await expect(
      seedEndpoint(world.orgA.id, { createdById: nobody }),
    ).rejects.toMatchObject({ code: "P2003" });
    await expect(
      prisma.webhookDelivery.create({
        data: {
          organizationId: world.orgA.id,
          endpointId: id,
          sequence: 0,
          createdById: nobody,
        },
      }),
    ).rejects.toMatchObject({ code: "P2003" });
  });

  it("deleting an organization deletes its webhook rows and no other organization's", async () => {
    const endpointA = await seedEndpoint(world.orgA.id);
    await seedLog(world.orgA.id, endpointA.id);
    await seedEndpoint(world.orgB.id);

    await prisma.organization.delete({ where: { id: world.orgA.id } });

    expect(await logCounts(world.orgA.id)).toEqual({
      endpoints: 0,
      events: 0,
      deliveries: 0,
      attempts: 0,
    });
    expect((await logCounts(world.orgB.id)).endpoints).toBe(1);
  });
});
