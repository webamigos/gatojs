import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { enqueue } = vi.hoisted(() => ({ enqueue: vi.fn() }));

vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  const registry = await webhooksProbeRegistry();
  const queuedAs = (id: string) => ({
    id,
    queued: {
      job: "queue.record",
      payload: (event: { payload: { endpointId: string } }) => ({
        subject: event.payload.endpointId,
      }),
    },
  });
  return {
    ...registry,
    moduleJobs: [
      {
        module: "queue",
        value: {
          "queue.record": {
            scope: "organization",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [{ enqueue }],
    moduleSubscribers: [
      ...registry.moduleSubscribers,
      {
        module: "queue",
        value: {
          "webhooks.endpoint-created": queuedAs("queue.created"),
          "webhooks.endpoint-updated": queuedAs("queue.updated"),
          "webhooks.endpoint-enabled": queuedAs("queue.enabled"),
          "webhooks.endpoint-disabled": queuedAs("queue.disabled"),
          "webhooks.secret-rotated": queuedAs("queue.rotated"),
          "webhooks.endpoint-deleted": queuedAs("queue.deleted"),
        },
      },
    ],
  };
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next-intl/server", async () => {
  const { createWebhooksIntlMock } =
    await import("@/features/webhooks/__tests__/webhooks-intl-fixture");
  return createWebhooksIntlMock();
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(({ href }: { href: string }) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), {
      digest: `NEXT_REDIRECT;replace;${href};307;`,
    });
  }),
}));
vi.mock("@/shared/lib/auth", async () => {
  const { currentSession } =
    await import("@/features/webhooks/__tests__/webhooks-world-fixture");
  return { auth: { api: { getSession: async () => currentSession.value } } };
});

import { prisma } from "@/shared/lib/prisma";
import { resetDatabase } from "@/test/integration/database";
import {
  deliveredEvents,
  webhooksProbe,
} from "../../../__tests__/webhooks-registry-fixture";
import {
  countEndpoints,
  currentSession,
  endpointRow,
  seedEndpoint,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEndpointEnabled,
  updateWebhookEndpoint,
} from "../endpoint-commands";

type Reader = Pick<typeof prisma, "webhookEndpoint">;

interface Enqueued {
  organizationId: string;
  envelope: { payload: { subject: string } };
}

const FAILED = {
  success: false,
  code: "webhooks.failed",
  error: "The webhook change could not be saved.",
};
const SEEDED = {
  description: "Seeded",
  enabled: true,
  previousSecretCiphertext: null,
};
const SEEDED_DISABLED = { ...SEEDED, enabled: false };

const createEndpoint = () =>
  createWebhookEndpoint({
    url: "https://hooks.example.com/in",
    description: "ERP",
    events: ["organizations.member-added"],
  });

const observed: unknown[] = [];
let world: World;

function visibleRow(reader: Reader, { organizationId, envelope }: Enqueued) {
  return reader.webhookEndpoint.findUnique({
    where: { id: envelope.payload.subject, organizationId },
    select: {
      description: true,
      enabled: true,
      previousSecretCiphertext: true,
    },
  });
}

beforeEach(async () => {
  await resetDatabase();
  webhooksProbe.reset();
  observed.length = 0;
  enqueue.mockReset();
  enqueue.mockImplementation(
    async (request: Enqueued, options: { tx: Reader }) => {
      observed.push({
        inTransaction: await visibleRow(options.tx, request),
        outside: await visibleRow(prisma, request),
        delivered: deliveredEvents().length,
      });
      return { outboxId: "outbox-1", duplicate: false };
    },
  );
  currentSession.value = null;
  world = await seedWorld();
  await signInAs(world.alice, world.orgA);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhook endpoint commands: queued subscribers join the transaction of the write", () => {
  it("create enqueues after its write and before its commit", async () => {
    expect((await createEndpoint()).success).toBe(true);

    expect(observed).toEqual([
      {
        inTransaction: {
          description: "ERP",
          enabled: true,
          previousSecretCiphertext: null,
        },
        outside: null,
        delivered: 0,
      },
    ]);
    expect(deliveredEvents()).toHaveLength(1);
  });

  it("create stores nothing when the enqueue fails", async () => {
    enqueue.mockRejectedValue(new Error("insert failed"));

    expect(await createEndpoint()).toEqual(FAILED);

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });

  it("a refused rotation enqueues, delivers and audits nothing", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    expect((await rotateWebhookSecret({ id })).success).toBe(true);
    expect(enqueue).toHaveBeenCalledTimes(1);
    enqueue.mockClear();
    webhooksProbe.reset();

    expect(await rotateWebhookSecret({ id })).toEqual({
      success: false,
      code: "webhooks.rotation-pending",
      error:
        "The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.",
    });

    expect(enqueue).toHaveBeenCalledTimes(0);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });

  describe.each([
    {
      name: "update",
      seededEnabled: true,
      run: (id: string) => updateWebhookEndpoint({ id, description: "ERP 2" }),
      outside: SEEDED,
      inTransaction: { ...SEEDED, description: "ERP 2" },
    },
    {
      name: "enable",
      seededEnabled: false,
      run: (id: string) => setWebhookEndpointEnabled({ id, enabled: true }),
      outside: SEEDED_DISABLED,
      inTransaction: SEEDED,
    },
    {
      name: "disable",
      seededEnabled: true,
      run: (id: string) => setWebhookEndpointEnabled({ id, enabled: false }),
      outside: SEEDED,
      inTransaction: SEEDED_DISABLED,
    },
    {
      name: "rotate",
      seededEnabled: true,
      run: (id: string) => rotateWebhookSecret({ id }),
      outside: SEEDED,
      inTransaction: {
        ...SEEDED,
        previousSecretCiphertext: "seeded-ciphertext",
      },
    },
    {
      name: "delete",
      seededEnabled: true,
      run: (id: string) => deleteWebhookEndpoint({ id }),
      outside: SEEDED_DISABLED,
      inTransaction: null,
    },
  ])("$name", ({ name, seededEnabled, run, outside, inTransaction }) => {
    it("enqueues after its write and before its commit", async () => {
      const { id } = await seedEndpoint(world.orgA.id, {
        enabled: seededEnabled,
      });

      expect((await run(id)).success).toBe(true);

      expect(observed).toEqual([{ inTransaction, outside, delivered: 0 }]);
      expect(deliveredEvents()).toHaveLength(1);
    });

    it.skipIf(name === "delete")(
      "changes nothing when the enqueue fails",
      async () => {
        const { id } = await seedEndpoint(world.orgA.id, {
          enabled: seededEnabled,
        });
        const before = await endpointRow(id, world.orgA.id);
        enqueue.mockRejectedValue(new Error("insert failed"));

        expect(await run(id)).toEqual(FAILED);

        expect(enqueue).toHaveBeenCalledTimes(1);
        expect(await endpointRow(id, world.orgA.id)).toEqual(before);
        expect(deliveredEvents()).toEqual([]);
        expect(webhooksProbe.audits).toEqual([]);
      },
    );
  });

  it("delete keeps the endpoint disabled when the enqueue fails, and a second delete removes it", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    enqueue.mockRejectedValueOnce(new Error("insert failed"));

    expect(await deleteWebhookEndpoint({ id })).toEqual(FAILED);

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      enabled: false,
    });
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);

    expect(await deleteWebhookEndpoint({ id })).toEqual({ success: true });

    expect(await countEndpoints(world.orgA.id)).toBe(0);
    expect(deliveredEvents()).toEqual([
      { name: "webhooks.endpoint-deleted", payload: { endpointId: id } },
    ]);
  });
});
