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

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { extensionPoints } from "@/extension-points.generated";
import { moduleJobs } from "@/server-registry.generated";
import { webhookEventNames } from "@/shared/lib/events/webhook-events";
import { createJobRegistry, type JobMap } from "@/shared/lib/jobs";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import type { ModuleEntry } from "@/shared/lib/modules/gato-config";
import { prisma } from "@/shared/lib/prisma";
import {
  runInOrganizationScope,
  withoutTenantScope,
} from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { transitionRequestCommand } from "../services/commands/transition-request-command";
import {
  createWorld,
  seedRequest,
  signInAs,
  type World,
} from "./requests-fixture";

interface EndpointCommands {
  createWebhookEndpoint(input: unknown): Promise<OperationResult<unknown>>;
}

const [loadEndpointCommands] = Object.values(
  import.meta.glob<EndpointCommands>(
    "../../webhooks/services/commands/endpoint-commands.ts",
  ),
);

const webhooksInstalled = loadEndpointCommands !== undefined;

let world: World;

function rows<Row>(sql: string): Promise<Row[]> {
  return withoutTenantScope("test assertion", () =>
    prisma.$queryRawUnsafe<Row[]>(sql, world.orgA),
  );
}

async function fanOutQueuedEvents(): Promise<void> {
  const queued = await rows<{ payload: unknown }>(
    `SELECT envelope->'payload' AS payload FROM job_outbox
      WHERE job = 'webhooks.fan-out' AND organization_id = $1::uuid`,
  );
  const { definition } =
    createJobRegistry({
      jobs: moduleJobs as unknown as ModuleEntry<JobMap>[],
      schedules: [],
    }).job("webhooks.fan-out") ?? {};
  if (definition === undefined) {
    throw new Error("the webhooks module has no job webhooks.fan-out");
  }
  const context = createTestJobContext({ organizationId: world.orgA });
  for (const { payload } of queued) {
    await runInOrganizationScope(world.orgA, () =>
      runInJobScope(async () => {
        await definition.run(definition.payload.parse(payload), context);
      }),
    );
  }
}

beforeEach(async () => {
  world = await createWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the event requests.request-transitioned in the catalog", () => {
  it("is stable and can be sent to webhooks", () => {
    expect(extensionPoints.events).toContainEqual(
      expect.objectContaining({
        key: "requests.request-transitioned",
        module: "requests",
        stability: "stable",
        webhook: true,
      }),
    );
    expect(webhookEventNames(extensionPoints)).toContain(
      "requests.request-transitioned",
    );
  });
});

describe.skipIf(!webhooksInstalled)("a webhook of a transition", () => {
  it("can be selected, and its delivery has no reason", async () => {
    await signInAs(world.anna, world.orgA);
    const { createWebhookEndpoint } = await loadEndpointCommands!();
    const request = await seedRequest({
      organizationId: world.orgA,
      number: "REQ/1/01/2027",
      status: "submitted",
      createdById: world.basia.id,
    });

    const endpoint = await createWebhookEndpoint({
      url: "https://hooks.example.com/in",
      description: "ERP",
      events: ["requests.request-transitioned"],
    });
    const cancelled = await transitionRequestCommand({
      recordId: request,
      transition: "cancel",
      from: "submitted",
      reason: "Duplicate",
    });
    await fanOutQueuedEvents();

    expect(endpoint.success).toBe(true);
    expect(
      await rows(
        `SELECT e.type, e.data, d.status
           FROM webhook_deliveries d JOIN webhook_events e ON e.id = d.event_id
          WHERE d.organization_id = $1::uuid`,
      ),
    ).toEqual([
      {
        type: "requests.request-transitioned",
        status: "pending",
        data: {
          workflow: "requests.request",
          recordId: request,
          statusChangeId: cancelled.data?.statusChangeId,
          transition: "cancel",
          from: "submitted",
          to: "cancelled",
        },
      },
    ]);
  });
});
