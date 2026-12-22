import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { deliveryRegistry } =
    await import("@/features/webhooks/__tests__/delivery-registry-fixture");
  const { subscribers } = await import("@/features/webhooks/subscribers");
  const registry = await deliveryRegistry();
  return {
    ...registry,
    moduleSubscribers: [
      ...registry.moduleSubscribers,
      {
        module: "webhooks",
        value: {
          "organizations.member-removed":
            subscribers["organizations.member-removed"],
        },
      },
    ],
  };
});
vi.mock("@/shared/lib/jobs/enqueue-job", async () => {
  const { recordEnqueue } =
    await import("@/features/webhooks/__tests__/queue-probe-fixture");
  return { enqueueJob: recordEnqueue };
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createWebhooksIntlMock } =
    await import("@/features/webhooks/__tests__/webhooks-intl-fixture");
  return createWebhooksIntlMock();
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return {
    auth: {
      api: { getSession: async () => currentSession.value },
      options: { secondaryStorage: undefined },
    },
  };
});

import { removeUserCommand } from "@/features/users/services/commands/remove-user-command";
import { prisma } from "@/shared/lib/prisma";
import { createOrganization, createUser } from "@/test/integration/database";
import {
  answer,
  asOrganizationJob,
  deliveriesOf,
  ENDPOINT_A,
  ENDPOINT_C,
  enqueuedJobs,
  fakeFetch,
  ORG_A,
  ORG_B,
  organizationContext,
  resetDeliveryWorld,
  seedWebhookEndpoint,
} from "../../__tests__/delivery-world-fixture";
import { postgresHarness } from "../../__tests__/postgres-harness-fixture";
import { signInAs } from "../../__tests__/webhooks-world-fixture";
import { deliverWebhook } from "../deliver";
import { fanOutWebhookEvent } from "../fan-out";
import type { FanOutPayload } from "../fan-out-payload";
import type { DeliverPayload } from "../delivery-job";

const LONG_AGO = new Date("2026-01-01T00:00:00.000Z");

let orgC: { id: string };
let u: { id: string };
let memberInA: { id: string };

function jobsNamed(name: string) {
  return enqueuedJobs().filter((job) => job.name === name);
}

async function runFanOuts(): Promise<void> {
  for (const { organizationId, payload } of jobsNamed("webhooks.fan-out")) {
    const scope = organizationId ?? "none";
    await asOrganizationJob(scope, () =>
      fanOutWebhookEvent(
        payload as FanOutPayload,
        organizationContext({ organizationId: scope }),
      ),
    );
  }
}

async function runDeliveries() {
  const receiver = fakeFetch(() => answer(204));
  for (const { organizationId, payload } of jobsNamed("webhooks.deliver")) {
    const scope = organizationId ?? "none";
    await asOrganizationJob(scope, () =>
      deliverWebhook(
        payload as DeliverPayload,
        organizationContext({ organizationId: scope }),
        { fetch: receiver.fetch },
      ),
    );
  }
  return receiver.calls;
}

beforeEach(async () => {
  await resetDeliveryWorld(postgresHarness);
  const admin = await createUser({ email: "admin@c.example", role: "admin" });
  u = await createUser({ email: "u@both.example" });
  orgC = await createOrganization({
    name: "Org C",
    createdAt: LONG_AGO,
    members: [{ userId: admin.id, role: "owner" }],
  });
  memberInA = await prisma.member.create({
    data: { organizationId: ORG_A, userId: u.id, role: "member" },
    select: { id: true },
  });
  await prisma.member.create({
    data: { organizationId: ORG_B, userId: u.id, role: "admin" },
  });
  await seedWebhookEndpoint({
    events: ["organizations.member-removed"],
    createdAt: LONG_AGO,
  });
  await seedWebhookEndpoint({
    id: ENDPOINT_C,
    organizationId: orgC.id,
    events: ["organizations.member-removed"],
    createdAt: LONG_AGO,
  });
  await signInAs(admin, orgC, { role: "admin" });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a removed account and the webhook endpoints of its organizations", () => {
  it("reaches the endpoint of A once with A in the body, and never the endpoint of C where the admin works", async () => {
    const result = await removeUserCommand({ userId: u.id });
    expect(result.success).toBe(true);

    await runFanOuts();
    const calls = await runDeliveries();

    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      type: "organizations.member-removed",
      timestamp: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      organizationId: ORG_A,
      data: { memberId: memberInA.id, userId: u.id, role: "member" },
    });
    expect(await deliveriesOf(ORG_A)).toMatchObject([
      { endpointId: ENDPOINT_A, status: "succeeded", attempts: 1 },
    ]);
    expect(await deliveriesOf(orgC.id)).toEqual([]);
  });

  it("queues one fan-out for A and one for B in the transaction of the removal", async () => {
    await removeUserCommand({ userId: u.id });

    const jobs = jobsNamed("webhooks.fan-out");
    expect(jobs).toHaveLength(2);
    expect(jobs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ organizationId: ORG_A, inTransaction: true }),
        expect.objectContaining({ organizationId: ORG_B, inTransaction: true }),
      ]),
    );
  });
});
