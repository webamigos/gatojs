import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server-registry.generated", async () => {
  const { webhooksProbeRegistry } =
    await import("@/features/webhooks/__tests__/webhooks-registry-fixture");
  return webhooksProbeRegistry();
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

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { resetDatabase } from "@/test/integration/database";
import {
  HELD_TRANSACTION_MS,
  openGates,
  watched,
  type Running,
} from "../../../__tests__/delete-gates-fixture";
import { untilBlocked } from "../../../__tests__/delivery-world-fixture";
import { postgresHarness } from "../../../__tests__/postgres-harness-fixture";
import {
  deliveredEvents,
  webhooksProbe,
} from "../../../__tests__/webhooks-registry-fixture";
import {
  countEndpoints,
  currentSession,
  endpointRow,
  seedEndpoint,
  seedEndpoints,
  seedWorld,
  signInAs,
  type World,
} from "../../../__tests__/webhooks-world-fixture";
import { openSecrets } from "../../endpoint-secret";
import {
  createWebhookEndpoint,
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEndpointEnabled,
  updateWebhookEndpoint,
} from "../endpoint-commands";

const INPUT = {
  url: "https://hooks.example.com/in",
  description: "ERP",
  events: ["organizations.member-added"],
};

const NOT_FOUND = {
  success: false,
  code: "webhooks.endpoint-not-found",
  error: "Endpoint not found.",
};

type Transaction = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

let world: World;

async function untilBlockedBy(processId: number): Promise<void> {
  await vi.waitFor(
    async () => {
      const [activity] = await prisma.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database()
          AND ${processId}::int = ANY(pg_blocking_pids(pid))`;
      expect(activity?.waiting, "the command waits for the row").toBe(1);
    },
    { timeout: 10_000, interval: 25 },
  );
}

async function whileAnotherTransactionHoldsTheRow<T>(
  change: (tx: Transaction) => Promise<unknown>,
  command: () => Promise<T>,
): Promise<T> {
  const { running } = await prisma.$transaction(
    async (tx) => {
      const [backend] = await tx.$queryRaw<
        { id: number }[]
      >`SELECT pg_backend_pid() AS id`;
      await change(tx);
      const running = command();
      await untilBlockedBy(backend?.id ?? 0);
      return { running };
    },
    { timeout: 20_000 },
  );
  return running;
}

async function inTheOrderOfTheLock<T>(
  endpointId: string,
  commands: (() => Promise<T>)[],
): Promise<T[]> {
  const gates = await openGates();
  try {
    const { running } = await prisma.$transaction(
      async (tx) => {
        await lockForOrganization(
          tx,
          world.orgA.id,
          `webhooks.endpoint:${endpointId}`,
        );
        const running: Promise<T>[] = [];
        const works: Running<unknown>[] = [];
        for (const command of commands) {
          const started = command();
          running.push(started);
          works.push(watched(started));
          await gates.untilAllWait(works);
        }
        return { running };
      },
      { timeout: HELD_TRANSACTION_MS },
    );
    return await Promise.all(running);
  } finally {
    await gates.close();
  }
}

function auditedChanges() {
  return webhooksProbe.audits.map(({ oldData, newData }) => ({
    oldData,
    newData,
  }));
}

beforeEach(async () => {
  // WHY: with vi.mock, commands started together can load the real auth instead of the mock.
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => currentSession.value) as never,
  );
  await resetDatabase();
  webhooksProbe.reset();
  currentSession.value = null;
  world = await seedWorld();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("webhook endpoint commands started together", () => {
  it("ten creates on an organization with 5 endpoints end with exactly 10", async () => {
    await seedEndpoints(world.orgA.id, 5);
    await signInAs(world.alice, world.orgA);

    const results = await Promise.all(
      Array.from({ length: 10 }, () => createWebhookEndpoint(INPUT)),
    );

    expect(await countEndpoints(world.orgA.id)).toBe(10);
    expect(results.filter(({ success }) => success)).toHaveLength(5);
    expect(
      results.filter(({ code }) => code === "webhooks.limit-reached"),
    ).toHaveLength(5);
    expect(deliveredEvents()).toHaveLength(5);
    expect(webhooksProbe.audits).toHaveLength(5);
  });

  it("two creates on an organization with 9 endpoints end with 10 and one refusal", async () => {
    await seedEndpoints(world.orgA.id, 9);
    await signInAs(world.alice, world.orgA);

    const results = await Promise.all([
      createWebhookEndpoint(INPUT),
      createWebhookEndpoint(INPUT),
    ]);

    expect(await countEndpoints(world.orgA.id)).toBe(10);
    expect(results.filter(({ success }) => success)).toHaveLength(1);
    expect(results.filter(({ success }) => !success)).toMatchObject([
      { code: "webhooks.limit-reached" },
    ]);
  });

  it("a create waits for another create of the same organization", async () => {
    await signInAs(world.alice, world.orgA);

    const { creating, endedDuring } = await prisma.$transaction(
      async (tx) => {
        await lockForOrganization(
          tx,
          world.orgA.id,
          "webhooks.create-endpoint",
        );
        let hasEnded = false;
        const creating = createWebhookEndpoint(INPUT).finally(() => {
          hasEnded = true;
        });
        await untilBlocked(postgresHarness, creating);
        return { creating, endedDuring: hasEnded };
      },
      { timeout: 15_000 },
    );

    expect(endedDuring).toBe(false);
    expect(await creating).toMatchObject({ success: true });
    expect(await countEndpoints(world.orgA.id)).toBe(1);
  });

  it("a create does not wait for an API key creation of the same organization", async () => {
    await signInAs(world.alice, world.orgA);

    const { creating, endedDuring } = await prisma.$transaction(
      async (tx) => {
        // WHY: this is the lock that createApiKeyCommand holds until its commit.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${world.orgA.id}))`;
        let hasEnded = false;
        const creating = createWebhookEndpoint(INPUT).finally(() => {
          hasEnded = true;
        });
        await untilBlocked(postgresHarness, creating);
        return { creating, endedDuring: hasEnded };
      },
      { timeout: 15_000 },
    );

    expect(await creating).toMatchObject({ success: true });
    expect(endedDuring).toBe(true);
  });

  it.each([1, 2, 3, 4, 5])(
    "two rotations store and return exactly one secret (round %i)",
    async () => {
      await signInAs(world.alice, world.orgA);
      const created = await createWebhookEndpoint(INPUT);
      const id = created.data?.id ?? "";
      webhooksProbe.reset();

      const results = await Promise.all([
        rotateWebhookSecret({ id }),
        rotateWebhookSecret({ id }),
      ]);

      const succeeded = results.filter(({ success }) => success);
      const refused = results.filter(({ success }) => !success);
      expect(succeeded).toHaveLength(1);
      expect(refused).toEqual([
        {
          success: false,
          code: "webhooks.rotation-pending",
          error:
            "The previous secret is still valid. Try again after it expires, or delete the endpoint and add it again.",
        },
      ]);
      expect(
        await openSecrets(await endpointRow(id, world.orgA.id), new Date()),
      ).toEqual([succeeded[0]?.data?.secret, created.data?.secret]);
      expect(deliveredEvents()).toEqual([
        { name: "webhooks.secret-rotated", payload: { endpointId: id } },
      ]);
      expect(webhooksProbe.audits).toHaveLength(1);
    },
  );

  it("rotations of two endpoints do not refuse each other", async () => {
    const { id: firstId } = await seedEndpoint(world.orgA.id);
    const { id: secondId } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    const results = await Promise.all([
      rotateWebhookSecret({ id: firstId }),
      rotateWebhookSecret({ id: secondId }),
    ]);

    expect(results.map(({ success }) => success)).toEqual([true, true]);
  });
});

describe("an endpoint that changes between the read and the write of a command", () => {
  it.each([
    [
      "update",
      true,
      (id: string) => updateWebhookEndpoint({ id, description: "ERP 2" }),
    ],
    [
      "disable",
      true,
      (id: string) => setWebhookEndpointEnabled({ id, enabled: false }),
    ],
    [
      "enable",
      false,
      (id: string) => setWebhookEndpointEnabled({ id, enabled: true }),
    ],
    ["rotate", true, (id: string) => rotateWebhookSecret({ id })],
    ["delete", true, (id: string) => deleteWebhookEndpoint({ id })],
  ] as const)(
    "%s finds no endpoint once it is deleted and leaves no trace",
    async (_name, enabled, command) => {
      const { id } = await seedEndpoint(world.orgA.id, { enabled });
      await signInAs(world.alice, world.orgA);

      const result = await whileAnotherTransactionHoldsTheRow(
        (tx) =>
          tx.webhookEndpoint.delete({
            where: { id, organizationId: world.orgA.id },
          }),
        () => command(id),
      );

      expect(result).toEqual(NOT_FOUND);
      expect(await countEndpoints(world.orgA.id)).toBe(0);
      expect(deliveredEvents()).toEqual([]);
      expect(webhooksProbe.audits).toEqual([]);
    },
  );

  it("disable succeeds without a trace when the endpoint was disabled meanwhile", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    const result = await whileAnotherTransactionHoldsTheRow(
      (tx) =>
        tx.webhookEndpoint.update({
          where: { id, organizationId: world.orgA.id },
          data: { enabled: false, disabledReason: "failures" },
        }),
      () => setWebhookEndpointEnabled({ id, enabled: false }),
    );

    expect(result).toEqual({ success: true });
    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      enabled: false,
      disabledReason: "failures",
    });
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  });
});

describe("updates of one endpoint that wait for its lock", () => {
  it("audit the address that each of them replaced", async () => {
    const { id } = await seedEndpoint(world.orgA.id, {
      url: "https://a.example.com/",
    });
    await signInAs(world.alice, world.orgA);

    const results = await inTheOrderOfTheLock(id, [
      () => updateWebhookEndpoint({ id, url: "https://b.example.com" }),
      () => updateWebhookEndpoint({ id, url: "https://c.example.com" }),
    ]);

    expect(results).toEqual([{ success: true }, { success: true }]);
    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      url: "https://c.example.com/",
    });
    expect(auditedChanges()).toHaveLength(2);
    expect(auditedChanges()).toContainEqual({
      oldData: { host: "a.example.com" },
      newData: { changed: ["url"], host: "b.example.com" },
    });
    expect(auditedChanges()).toContainEqual({
      oldData: { host: "b.example.com" },
      newData: { changed: ["url"], host: "c.example.com" },
    });
  });

  it("audit the events that each of them replaced", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    await inTheOrderOfTheLock(id, [
      () => updateWebhookEndpoint({ id, events: ["users.invited"] }),
      () =>
        updateWebhookEndpoint({ id, events: ["organizations.member-removed"] }),
    ]);

    expect(auditedChanges()).toHaveLength(2);
    expect(auditedChanges()).toContainEqual({
      oldData: { events: ["organizations.member-added"] },
      newData: { changed: ["events"], events: ["users.invited"] },
    });
    expect(auditedChanges()).toContainEqual({
      oldData: { events: ["users.invited"] },
      newData: {
        changed: ["events"],
        events: ["organizations.member-removed"],
      },
    });
  });

  it("write once when the second repeats the first", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);
    const change = () =>
      updateWebhookEndpoint({ id, url: "https://b.example.com" });

    const results = await inTheOrderOfTheLock(id, [change, change]);

    expect(results).toEqual([{ success: true }, { success: true }]);
    expect(auditedChanges()).toEqual([
      {
        oldData: { host: "seeded.example.com" },
        newData: { changed: ["url"], host: "b.example.com" },
      },
    ]);
    expect(deliveredEvents()).toHaveLength(1);
  });

  it("write twice when the second brings the old address back", async () => {
    const { id } = await seedEndpoint(world.orgA.id);
    await signInAs(world.alice, world.orgA);

    const results = await inTheOrderOfTheLock(id, [
      () => updateWebhookEndpoint({ id, url: "https://b.example.com" }),
      () => updateWebhookEndpoint({ id, url: "https://seeded.example.com/in" }),
    ]);

    expect(results).toEqual([{ success: true }, { success: true }]);
    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      url: "https://seeded.example.com/in",
    });
    expect(auditedChanges()).toHaveLength(2);
    expect(auditedChanges()).toContainEqual({
      oldData: { host: "b.example.com" },
      newData: { changed: ["url"], host: "seeded.example.com" },
    });
  });

  async function impersonatedAfterTheOwner(
    id: string,
    url: string,
  ): Promise<unknown> {
    const [, impersonated] = await inTheOrderOfTheLock(id, [
      async () => {
        await signInAs(world.alice, world.orgA);
        return updateWebhookEndpoint({
          id,
          url: "https://owner.example.com/new",
        });
      },
      async () => {
        await signInAs(world.alice, world.orgA, {
          impersonatedBy: world.superadmin.id,
        });
        return updateWebhookEndpoint({ id, url, description: "ERP 2" });
      },
    ]);
    return impersonated;
  }

  it("refuse to an impersonator the address that the owner has just replaced", async () => {
    const { id } = await seedEndpoint(world.orgA.id);

    expect(
      await impersonatedAfterTheOwner(id, "https://seeded.example.com/in"),
    ).toEqual({
      success: false,
      code: "core.impersonation-blocked",
      error:
        "This action is not available while you act as another user. Return to your own account first.",
    });

    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      url: "https://owner.example.com/new",
      description: "Seeded",
    });
    expect(webhooksProbe.audits).toHaveLength(1);
    expect(deliveredEvents()).toHaveLength(1);
  });

  it("allow an impersonator to repeat the address that the owner has just saved", async () => {
    const { id } = await seedEndpoint(world.orgA.id);

    expect(
      await impersonatedAfterTheOwner(id, "https://owner.example.com/new"),
    ).toEqual({ success: true });

    expect(await endpointRow(id, world.orgA.id)).toMatchObject({
      url: "https://owner.example.com/new",
      description: "ERP 2",
    });
    expect(auditedChanges()).toHaveLength(2);
    expect(auditedChanges()).toContainEqual({
      oldData: undefined,
      newData: { changed: ["description"] },
    });
  });
});
