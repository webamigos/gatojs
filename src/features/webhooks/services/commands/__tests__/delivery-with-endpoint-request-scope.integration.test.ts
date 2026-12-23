import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry();
});
vi.mock("@/modules.data.generated", async (importOriginal) => ({
  modules: [
    ...(await importOriginal<typeof import("@/modules.data.generated")>())
      .modules,
    {
      key: "probe",
      nav: [],
      routePrefixes: [],
      commands: ["probe.read-deliveries"],
    },
  ],
}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", () => ({ getLocale: vi.fn(async () => "en") }));
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { resetDatabase } from "@/test/integration/database";
import {
  currentSession,
  seedEndpoint,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";

const readDeliveries = defineCommand({
  key: "probe.read-deliveries",
  module: "probe",
  access: "member",
  input: z.object({ from: z.string() }),
  failureMessage: "Probe failed",
  run: async ({ from }): Promise<OperationResult<unknown>> => {
    const deliveries = await prisma.webhookDelivery.findMany({
      where: { organizationId: from },
      include: { endpoint: true },
    });
    return {
      success: true,
      data: deliveries.map(({ status, endpoint }) => ({
        status,
        url: endpoint.url,
      })),
    };
  },
});

let world: World;

async function seedDelivery(organizationId: string, url: string) {
  const endpoint = await seedEndpoint(organizationId, { url });
  await prisma.webhookDelivery.create({
    data: {
      organizationId,
      endpointId: endpoint.id,
      status: "delivered",
      attempts: 1,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  currentSession.value = null;
  world = await seedWorld();
  await seedDelivery(world.orgA.id, "https://a.example.com/in");
  await seedDelivery(world.orgB.id, "https://b.example.com/in");
  await signInAs(world.alice, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a command of A that reads deliveries with their endpoint", () => {
  it("gets the deliveries of A", async () => {
    await expect(
      runCommand(readDeliveries, { from: world.orgA.id }, undefined),
    ).resolves.toEqual({
      success: true,
      data: [{ status: "delivered", url: "https://a.example.com/in" }],
    });
  });

  it("is refused the deliveries of B", async () => {
    await expect(
      runCommand(readDeliveries, { from: world.orgB.id }, undefined),
    ).resolves.toEqual({ success: false, error: "Probe failed" });
  });
});
