import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

const { projectConfig } = vi.hoisted(() => ({
  projectConfig: {
    modules: {
      webhooks: { permissions: { "webhooks.manage": ["owner"] } },
    },
    organizationRoles: {
      integrator: {
        base: "admin",
        permissions: ["webhooks.manage"],
        label: { pl: "Integrator", en: "Integrator" },
      },
      deputy: {
        base: "admin",
        permissions: [],
        label: { pl: "Deputy", en: "Deputy" },
      },
      helpdesk: {
        base: "member",
        permissions: ["webhooks.manage"],
        label: { pl: "Helpdesk", en: "Helpdesk" },
      },
    },
  } as GatoConfig,
}));

vi.mock("@/gato.config", () => ({ default: projectConfig }));
vi.mock("@/shared/lib/prisma", async () => {
  const { memoryPrisma } =
    await import("@/features/webhooks/__tests__/memory-prisma-fixture");
  return { prisma: memoryPrisma };
});
vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry, setUnitEnv } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  setUnitEnv();
  const registry = await deliveryRegistry();
  return {
    ...registry,
    gatoConfig: { ...registry.gatoConfig, ...projectConfig },
  };
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { createUser } from "@/test/integration/database";
import {
  enqueuedMails,
  ORG_A,
  ORG_B,
  resetDeliveryWorld,
  seedWebhookEndpoint,
} from "../../__tests__/delivery-world-fixture";
import { disableAutomatically } from "../../__tests__/disable-endpoint-fixture";
import { memoryHarness } from "../../__tests__/memory-prisma-fixture";

async function join(
  email: string,
  roles: { organizationId: string; role: string }[],
): Promise<void> {
  const { id } = await createUser({ email });
  for (const { organizationId, role } of roles) {
    await prisma.member.create({ data: { organizationId, userId: id, role } });
  }
}

async function mailedTo(): Promise<string[]> {
  await disableAutomatically("gone");
  return enqueuedMails().map(({ to }) => to);
}

describe("the people told about a disabled endpoint when the project takes webhooks.manage from admins", () => {
  let mail: MailCapture;

  beforeEach(async () => {
    await resetDeliveryWorld(memoryHarness);
    await seedWebhookEndpoint();
    mail = captureMail();
  });

  afterEach(() => {
    mail.restore();
  });

  it("are the owner and a role based on admin that was granted the permission", async () => {
    await join("ines@a.example", [
      { organizationId: ORG_A, role: "integrator" },
    ]);
    await join("dora@a.example", [{ organizationId: ORG_A, role: "deputy" }]);
    await join("hugo@a.example", [{ organizationId: ORG_A, role: "helpdesk" }]);
    await join("ivan@b.example", [
      { organizationId: ORG_B, role: "integrator" },
    ]);

    expect(await mailedTo()).toEqual(["alice@a.example", "ines@a.example"]);
  });
});
