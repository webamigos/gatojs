import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { captureMail } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { captureLogs } from "@/test/logs";
import {
  resendWebhookDelivery,
  sendWebhookTest,
} from "../services/commands/delivery-commands";
import {
  deleteWebhookEndpoint,
  rotateWebhookSecret,
  setWebhookEndpointEnabled,
  updateWebhookEndpoint,
} from "../services/commands/endpoint-commands";
import { deliverWebhook } from "../services/deliver";
import {
  getWebhookDelivery,
  listWebhookDeliveries,
} from "../services/queries/delivery-queries";
import { getWebhookEndpoint } from "../services/queries/endpoint-queries";
import {
  answer,
  asOrganizationJob,
  atTime,
  attemptsOf,
  deliveriesOf,
  DELIVERY,
  deliveryRow,
  ENDPOINT_A,
  ENDPOINT_B,
  ENDPOINT_C,
  endpointState,
  enqueuedJobs,
  enqueuedSubscribers,
  EVENT_ID,
  fakeFetch,
  middle,
  ORG_A,
  ORG_B,
  organizationContext,
  OTHER_DELIVERY,
  resetDeliveryWorld,
  seedPendingDelivery,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  seedWebhookEvent,
  untilBlocked,
  type DeliveryHarness,
} from "./delivery-world-fixture";
import { disableAutomatically } from "./disable-endpoint-fixture";
import { queueProbe } from "./queue-probe-fixture";
import { deliveredEvents, webhooksProbe } from "./webhooks-registry-fixture";
import { signInAs, type World } from "./webhooks-world-fixture";

const DENIED = {
  success: false,
  code: "core.denied",
  error: "You do not have permission",
};
const UNCONFIRMED = {
  success: false,
  code: "core.service-mode-confirmation-required",
  error: "Confirm the change in service mode",
};
const FAILED = {
  success: false,
  code: "webhooks.failed",
  error: "The webhook change could not be saved.",
};
const DELIVERY_NOT_FOUND = {
  success: false,
  code: "webhooks.delivery-not-found",
  error: "Delivery not found.",
};
const ENDPOINT_NOT_FOUND = {
  success: false,
  code: "webhooks.endpoint-not-found",
  error: "Endpoint not found.",
};
const ENDPOINT_DISABLED = {
  success: false,
  code: "webhooks.endpoint-disabled",
  error: "The endpoint is disabled. Enable the endpoint first.",
};
const TOO_MANY = {
  success: false,
  code: "webhooks.too-many-manual-deliveries",
  error:
    "An organization can send at most 10 test messages and resends in 60 seconds. Try again in a minute.",
};
const CONFIRMED_ORG_A = { serviceModeConfirmed: true, organizationId: ORG_A };
const CONFIRMED_ORG_B = { serviceModeConfirmed: true, organizationId: ORG_B };

const TYPED_ENDPOINT = "0190A000-0000-7000-8000-00000000E001";
const TYPED_DELIVERY = "0190A000-0000-7000-8000-00000000D001";

const COMMANDS_BY_TYPED_ID: [
  string,
  () => Promise<{ success: boolean }>,
  string,
][] = [
  [
    "update",
    () => updateWebhookEndpoint({ id: TYPED_ENDPOINT, description: "ERP 2" }),
    "webhooks.endpoint-updated",
  ],
  [
    "disable",
    () => setWebhookEndpointEnabled({ id: TYPED_ENDPOINT, enabled: false }),
    "webhooks.endpoint-disabled",
  ],
  [
    "rotate",
    () => rotateWebhookSecret({ id: TYPED_ENDPOINT }),
    "webhooks.secret-rotated",
  ],
  [
    "delete",
    () => deleteWebhookEndpoint({ id: TYPED_ENDPOINT }),
    "webhooks.endpoint-deleted",
  ],
  ["test", () => sendWebhookTest({ id: TYPED_ENDPOINT }), "webhooks.test-sent"],
  [
    "resend",
    () => resendWebhookDelivery({ deliveryId: TYPED_DELIVERY }),
    "webhooks.delivery-resent",
  ],
];

const COMMANDS: [string, (confirmation?: unknown) => Promise<unknown>][] = [
  [
    "resend",
    (confirmation) =>
      resendWebhookDelivery({ deliveryId: DELIVERY }, confirmation),
  ],
  ["test", (confirmation) => sendWebhookTest({ id: ENDPOINT_A }, confirmation)],
];

async function addedDeliveries() {
  return (await deliveriesOf(ORG_A)).filter(({ id }) => id !== DELIVERY);
}

async function sentFor(deliveryId: string) {
  const { fetch, calls } = fakeFetch(() => answer(204));
  const outcome = await asOrganizationJob(ORG_A, () =>
    deliverWebhook({ deliveryId, attempt: 1 }, organizationContext(), {
      fetch,
      now: () => new Date(),
      random: middle,
    }),
  );
  return { outcome, init: calls[0]?.init };
}

export function describeDeliveryCommands(harness: DeliveryHarness): void {
  let world: World;

  beforeEach(async () => {
    world = await resetDeliveryWorld(harness);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function expectNothingAdded(): Promise<void> {
    expect(await addedDeliveries()).toEqual([]);
    expect(enqueuedJobs()).toEqual([]);
    expect(deliveredEvents()).toEqual([]);
    expect(webhooksProbe.audits).toEqual([]);
  }

  describe(`resendWebhookDelivery on ${harness.store}`, () => {
    beforeEach(async () => {
      await seedPendingDelivery({ status: "failed", attempts: 10 });
    });

    it("adds a delivery of the same event and enqueues its first attempt", async () => {
      await signInAs(world.adam, world.orgA);

      const result = await resendWebhookDelivery({ deliveryId: DELIVERY });

      const [added, ...others] = await addedDeliveries();
      expect(others).toEqual([]);
      expect(result).toEqual({
        success: true,
        data: { deliveryId: added?.id },
      });
      expect(added).toMatchObject({
        organizationId: ORG_A,
        endpointId: ENDPOINT_A,
        eventId: EVENT_ID,
        sequence: 1,
        status: "pending",
        attempts: 0,
        nextAttemptAt: expect.any(Date),
        createdById: world.adam.id,
      });
      expect(enqueuedJobs()).toEqual([
        {
          organizationId: ORG_A,
          name: "webhooks.deliver",
          payload: { deliveryId: added?.id, attempt: 1 },
          jobKey: `${added?.id}:1`,
          delayMs: 0,
          inTransaction: true,
        },
      ]);
      expect(await deliveryRow()).toMatchObject({
        status: "failed",
        attempts: 10,
      });
    });

    it("sends the original webhook-id again", async () => {
      await signInAs(world.adam, world.orgA);
      await resendWebhookDelivery({ deliveryId: DELIVERY });
      const [added] = await addedDeliveries();

      const { outcome, init } = await sentFor(added?.id ?? "");

      expect(outcome).toBe("succeeded");
      expect(init?.headers["webhook-id"]).toBe(
        "0190a000-0000-7000-8000-000000000001",
      );
      expect(JSON.parse(init?.body ?? "{}")).toMatchObject({
        id: "0190a000-0000-7000-8000-000000000001",
        type: "uploads.deleted",
        data: { uploadId: "up-1" },
      });
    });

    it("emits one event and writes one audit row, for the new delivery", async () => {
      await signInAs(world.adam, world.orgA);

      await resendWebhookDelivery({ deliveryId: DELIVERY });

      const [added] = await addedDeliveries();
      expect(deliveredEvents()).toEqual([
        {
          name: "webhooks.delivery-resent",
          payload: {
            endpointId: ENDPOINT_A,
            deliveryId: added?.id,
            eventId: "0190a000-0000-7000-8000-000000000001",
          },
        },
      ]);
      expect(webhooksProbe.audits).toHaveLength(1);
      expect(webhooksProbe.audits[0]).toMatchObject({
        organizationId: ORG_A,
        actorUserId: world.adam.id,
        action: "webhook.delivery_resent",
        entityType: "webhook_endpoint",
        entityId: ENDPOINT_A,
      });
      expect(webhooksProbe.audits[0]?.newData).toEqual({
        eventId: EVENT_ID,
        deliveryId: added?.id,
      });
      expect(enqueuedSubscribers()).toEqual([
        {
          organizationId: ORG_A,
          payload: {
            event: "webhooks.delivery-resent",
            data: {
              endpointId: ENDPOINT_A,
              deliveryId: added?.id,
              eventId: EVENT_ID,
            },
          },
          inTransaction: true,
        },
      ]);
    });

    it("numbers a second resend after the first", async () => {
      await signInAs(world.alice, world.orgA);

      await resendWebhookDelivery({ deliveryId: DELIVERY });
      await resendWebhookDelivery({ deliveryId: DELIVERY });

      expect(
        (await addedDeliveries()).map(({ sequence }) => sequence).sort(),
      ).toEqual([1, 2]);
    });

    it("finds no delivery of another organization", async () => {
      await signInAs(world.bob, world.orgB);

      expect(await resendWebhookDelivery({ deliveryId: DELIVERY })).toEqual(
        DELIVERY_NOT_FOUND,
      );
      await expectNothingAdded();
      expect(await deliveriesOf(ORG_B)).toEqual([]);
    });

    it("finds no delivery with an unknown id", async () => {
      await signInAs(world.alice, world.orgA);

      expect(
        await resendWebhookDelivery({
          deliveryId: "0190a000-0000-7000-8000-00000000dfff",
        }),
      ).toEqual(DELIVERY_NOT_FOUND);
      await expectNothingAdded();
    });

    it("is refused for a disabled endpoint", async () => {
      await prisma.webhookEndpoint.updateMany({
        where: { id: ENDPOINT_A, organizationId: ORG_A },
        data: { enabled: false, disabledReason: "manual" },
      });
      await signInAs(world.adam, world.orgA);

      expect(await resendWebhookDelivery({ deliveryId: DELIVERY })).toEqual(
        ENDPOINT_DISABLED,
      );
      await expectNothingAdded();
    });

    it("finds no delivery to repeat for a test message", async () => {
      await prisma.webhookDelivery.updateMany({
        where: { id: DELIVERY, organizationId: ORG_A },
        data: { eventId: null },
      });
      await signInAs(world.adam, world.orgA);

      expect(await resendWebhookDelivery({ deliveryId: DELIVERY })).toEqual(
        DELIVERY_NOT_FOUND,
      );
      await expectNothingAdded();
    });

    it.each([[{}], [{ deliveryId: "d-1" }], [null]])(
      "refuses the input %j",
      async (input) => {
        await signInAs(world.adam, world.orgA);

        expect(await resendWebhookDelivery(input)).toEqual(FAILED);
        await expectNothingAdded();
      },
    );
  });

  describe(`sendWebhookTest on ${harness.store}`, () => {
    beforeEach(async () => {
      await seedPendingDelivery();
    });

    it("adds a delivery without an event and enqueues its first attempt", async () => {
      await signInAs(world.adam, world.orgA);

      const result = await sendWebhookTest({ id: ENDPOINT_A });

      const [added, ...others] = await addedDeliveries();
      expect(others).toEqual([]);
      expect(result).toEqual({
        success: true,
        data: { deliveryId: added?.id },
      });
      expect(added).toMatchObject({
        endpointId: ENDPOINT_A,
        eventId: null,
        status: "pending",
        attempts: 0,
        nextAttemptAt: expect.any(Date),
        createdById: world.adam.id,
      });
      expect(enqueuedJobs()).toEqual([
        {
          organizationId: ORG_A,
          name: "webhooks.deliver",
          payload: { deliveryId: added?.id, attempt: 1 },
          jobKey: `${added?.id}:1`,
          delayMs: 0,
          inTransaction: true,
        },
      ]);
      const { outcome, init } = await sentFor(added?.id ?? "");
      expect(outcome).toBe("succeeded");
      expect(JSON.parse(init?.body ?? "{}")).toMatchObject({
        type: "webhooks.test",
        organizationId: ORG_A,
        data: { message: "Test message" },
      });
    });

    it("emits one event and writes one audit row", async () => {
      await signInAs(world.adam, world.orgA);

      await sendWebhookTest({ id: ENDPOINT_A });

      const [added] = await addedDeliveries();
      expect(deliveredEvents()).toEqual([
        {
          name: "webhooks.test-sent",
          payload: { endpointId: ENDPOINT_A, deliveryId: added?.id },
        },
      ]);
      expect(webhooksProbe.audits).toHaveLength(1);
      expect(webhooksProbe.audits[0]).toMatchObject({
        organizationId: ORG_A,
        actorUserId: world.adam.id,
        action: "webhook.test_sent",
        entityType: "webhook_endpoint",
        entityId: ENDPOINT_A,
      });
      expect(webhooksProbe.audits[0]?.newData).toEqual({
        deliveryId: added?.id,
      });
      expect(enqueuedSubscribers()).toEqual([
        {
          organizationId: ORG_A,
          payload: {
            event: "webhooks.test-sent",
            data: { endpointId: ENDPOINT_A, deliveryId: added?.id },
          },
          inTransaction: true,
        },
      ]);
    });

    it("can be sent twice", async () => {
      await signInAs(world.adam, world.orgA);

      await sendWebhookTest({ id: ENDPOINT_A });
      await sendWebhookTest({ id: ENDPOINT_A });

      expect(await addedDeliveries()).toHaveLength(2);
    });

    it("finds no endpoint of another organization", async () => {
      await signInAs(world.bob, world.orgB);

      expect(await sendWebhookTest({ id: ENDPOINT_A })).toEqual(
        ENDPOINT_NOT_FOUND,
      );
      await expectNothingAdded();
      expect(await deliveriesOf(ORG_B)).toEqual([]);
    });

    it("is refused for a disabled endpoint", async () => {
      await prisma.webhookEndpoint.updateMany({
        where: { id: ENDPOINT_A, organizationId: ORG_A },
        data: { enabled: false, disabledReason: "manual" },
      });
      await signInAs(world.adam, world.orgA);

      expect(await sendWebhookTest({ id: ENDPOINT_A })).toEqual(
        ENDPOINT_DISABLED,
      );
      await expectNothingAdded();
    });

    it("refuses an invalid id", async () => {
      await signInAs(world.adam, world.orgA);

      expect(await sendWebhookTest({ id: "e-1" })).toEqual(FAILED);
      await expectNothingAdded();
    });
  });

  describe.each(COMMANDS)(`%s on ${harness.store}`, (_name, command) => {
    beforeEach(async () => {
      await seedPendingDelivery();
    });

    it("is denied to a member", async () => {
      await signInAs(world.carol, world.orgA);

      expect(await command()).toEqual(DENIED);
      await expectNothingAdded();
    });

    it("needs a session", async () => {
      await expect(command()).rejects.toThrow("NEXT_REDIRECT");
      await expectNothingAdded();
    });

    it.each([
      ["no confirmation", undefined],
      ["a confirmation of another organization", CONFIRMED_ORG_B],
    ])("is refused in service mode with %s", async (_label, confirmation) => {
      await signInAs(world.superadmin, world.orgA, { role: "superadmin" });

      expect(await command(confirmation)).toEqual(UNCONFIRMED);
      await expectNothingAdded();
    });

    it("runs in service mode when confirmed, and the audit row says so", async () => {
      await signInAs(world.superadmin, world.orgA, { role: "superadmin" });

      expect(await command(CONFIRMED_ORG_A)).toMatchObject({ success: true });

      expect(await addedDeliveries()).toHaveLength(1);
      expect(webhooksProbe.audits).toMatchObject([{ serviceMode: true }]);
    });

    it("adds nothing when the enqueue fails", async () => {
      await signInAs(world.adam, world.orgA);
      queueProbe.failure = new Error("queue down");

      expect(await command()).toEqual(FAILED);

      await expectNothingAdded();
    });

    it("adds nothing when a subscriber of its event can't be enqueued", async () => {
      await signInAs(world.adam, world.orgA);
      queueProbe.subscriberFailure = new Error("queue down");

      expect(await command()).toEqual(FAILED);

      expect(await addedDeliveries()).toEqual([]);
      expect(deliveredEvents()).toEqual([]);
      expect(webhooksProbe.audits).toEqual([]);
    });

    it("leaves the secret out of the logs, the audit, the event and the job", async () => {
      await signInAs(world.adam, world.orgA);
      const logs = captureLogs();
      let result: unknown;
      try {
        result = await command();
      } finally {
        logs.restore();
      }

      expect(result).toMatchObject({ success: true });
      const kept = JSON.stringify([
        result,
        logs.records,
        webhooksProbe.audits,
        deliveredEvents(),
        enqueuedJobs(),
      ]);
      expect(kept).not.toContain("whsec_");
      expect(kept).not.toContain("MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw");
    });
  });

  describe(`the limit of manual deliveries on ${harness.store}`, () => {
    beforeEach(async () => {
      await seedPendingDelivery({
        createdAt: new Date("2026-12-19T08:00:00.000Z"),
      });
      await seedWebhookEndpoint({ id: ENDPOINT_B });
      await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
      atTime("2026-12-19T10:00:00.000Z");
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    async function seedManual(
      howMany: number,
      overrides: Parameters<typeof seedWebhookDelivery>[0] = {},
    ): Promise<void> {
      await prisma.webhookDelivery.createMany({
        data: Array.from({ length: howMany }, () => ({
          organizationId: ORG_A,
          endpointId: ENDPOINT_B,
          createdById: world.alice.id,
          status: "succeeded",
          createdAt: new Date("2026-12-19T09:59:30.000Z"),
          ...overrides,
          eventId: null,
        })),
      });
    }

    it.each(COMMANDS)(
      "refuses the 11th in 60 seconds: %s",
      async (_name, command) => {
        await seedManual(10);
        await signInAs(world.adam, world.orgA);

        expect(await command()).toEqual(TOO_MANY);

        expect(await addedDeliveries()).toHaveLength(10);
        expect(enqueuedJobs()).toEqual([]);
        expect(deliveredEvents()).toEqual([]);
        expect(webhooksProbe.audits).toEqual([]);
      },
    );

    it.each(COMMANDS)("allows the 10th: %s", async (_name, command) => {
      await seedManual(9);
      await signInAs(world.adam, world.orgA);

      expect(await command()).toMatchObject({ success: true });
      expect(await command()).toEqual(TOO_MANY);

      expect(await addedDeliveries()).toHaveLength(10);
    });

    it("counts tests and resends together", async () => {
      await signInAs(world.adam, world.orgA);
      for (let pair = 0; pair < 5; pair += 1) {
        await sendWebhookTest({ id: ENDPOINT_A });
        await resendWebhookDelivery({ deliveryId: DELIVERY });
      }
      expect(await addedDeliveries()).toHaveLength(10);

      expect(await sendWebhookTest({ id: ENDPOINT_A })).toEqual(TOO_MANY);
      expect(await resendWebhookDelivery({ deliveryId: DELIVERY })).toEqual(
        TOO_MANY,
      );

      expect(await addedDeliveries()).toHaveLength(10);
    });

    it.each(COMMANDS)(
      "frees a place 60 seconds after the first: %s",
      async (_name, command) => {
        await seedManual(9);
        await seedManual(1, {
          createdAt: new Date("2026-12-19T09:59:00.001Z"),
        });
        await signInAs(world.adam, world.orgA);

        expect(await command()).toEqual(TOO_MANY);
        vi.setSystemTime(new Date("2026-12-19T10:00:00.001Z"));
        expect(await command()).toMatchObject({ success: true });
      },
    );

    it.each<[string, Parameters<typeof seedManual>[1]]>([
      ["automatic deliveries", { createdById: null }],
      [
        "deliveries of another organization",
        { organizationId: ORG_B, endpointId: ENDPOINT_C },
      ],
    ])("does not count %s", async (_label, overrides) => {
      await seedManual(10, overrides);
      await signInAs(world.adam, world.orgA);

      expect(await sendWebhookTest({ id: ENDPOINT_A })).toMatchObject({
        success: true,
      });
      expect(
        await resendWebhookDelivery({ deliveryId: DELIVERY }),
      ).toMatchObject({ success: true });
    });

    it("a test and a resend wait for one lock, and only one of them gets the last place", async () => {
      await seedManual(9);
      await signInAs(world.adam, world.orgA);

      const { running } = await prisma.$transaction(
        async (tx) => {
          await lockForOrganization(tx, ORG_A, "webhooks.resend");
          const running: Promise<{ success: boolean; code?: string }>[] = [];
          for (const command of [
            () => sendWebhookTest({ id: ENDPOINT_A }),
            () => resendWebhookDelivery({ deliveryId: DELIVERY }),
          ]) {
            running.push(command());
            await new Promise((resolve) => setTimeout(resolve, 300));
          }
          expect(await addedDeliveries()).toHaveLength(9);
          return { running };
        },
        { timeout: 15_000 },
      );
      const results = await Promise.all(running);

      expect(results.filter(({ success }) => success)).toHaveLength(1);
      expect(results.filter(({ success }) => !success)).toEqual([TOO_MANY]);
      expect(await addedDeliveries()).toHaveLength(10);
    });
  });

  describe(`an id sent in upper case on ${harness.store}`, () => {
    beforeEach(async () => {
      await seedPendingDelivery();
    });

    it.each(COMMANDS_BY_TYPED_ID)(
      "%s finds the row and reports its lower-case id",
      async (_name, command, event) => {
        await signInAs(world.adam, world.orgA);

        expect(await command()).toMatchObject({ success: true });

        expect(deliveredEvents()).toMatchObject([
          { name: event, payload: { endpointId: ENDPOINT_A } },
        ]);
        expect(webhooksProbe.audits).toMatchObject([{ entityId: ENDPOINT_A }]);
      },
    );

    it.each(COMMANDS_BY_TYPED_ID)(
      "%s finds nothing of another organization",
      async (_name, command) => {
        await signInAs(world.bob, world.orgB);

        expect(await command()).toMatchObject({ success: false });

        await expectNothingAdded();
      },
    );

    it("the queries find the rows", async () => {
      await seedWebhookDelivery({
        id: OTHER_DELIVERY,
        sequence: 1,
        createdAt: new Date("2026-12-19T09:00:00.000Z"),
      });
      await signInAs(world.adam, world.orgA);

      const page = await listWebhookDeliveries({ endpointId: TYPED_ENDPOINT });
      const next = await listWebhookDeliveries({
        endpointId: TYPED_ENDPOINT,
        cursor: TYPED_DELIVERY,
      });

      expect(await getWebhookEndpoint(TYPED_ENDPOINT)).toMatchObject({
        id: ENDPOINT_A,
      });
      expect(await getWebhookDelivery(TYPED_DELIVERY)).toMatchObject({
        id: DELIVERY,
      });
      expect(page.items.map(({ id }) => id)).toEqual([
        DELIVERY,
        OTHER_DELIVERY,
      ]);
      expect(next.items.map(({ id }) => id)).toEqual([OTHER_DELIVERY]);
    });
  });

  describe(`endpoint commands next to the delivery on ${harness.store}`, () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("an endpoint that an admin enables again is not mailed about twice in a day", async () => {
      atTime("2026-12-19T10:00:00.000Z");
      await seedPendingDelivery();
      await signInAs(world.adam, world.orgA);
      const mail = captureMail();
      try {
        await disableAutomatically("gone");
        vi.setSystemTime(new Date("2026-12-19T10:05:00.000Z"));
        expect(
          await setWebhookEndpointEnabled({ id: ENDPOINT_A, enabled: true }),
        ).toEqual({ success: true });
        await disableAutomatically("gone");
      } finally {
        mail.restore();
      }

      expect(mail.sent).toHaveLength(2);
      expect(deliveredEvents()).toHaveLength(3);
    });

    it("delete waits for the lock of the endpoint", async () => {
      await seedPendingDelivery();
      await signInAs(world.adam, world.orgA);
      const endpoints = () =>
        prisma.webhookEndpoint.count({ where: { organizationId: ORG_A } });

      const { deleting } = await prisma.$transaction(
        async (tx) => {
          await lockForOrganization(
            tx,
            ORG_A,
            "webhooks.endpoint:0190a000-0000-7000-8000-00000000e001",
          );
          const deleting = deleteWebhookEndpoint({ id: ENDPOINT_A });
          await untilBlocked(harness, deleting);
          expect(await endpoints()).toBe(1);
          expect(deliveredEvents()).toEqual([]);
          return { deleting };
        },
        { timeout: 15_000 },
      );

      expect(await deleting).toEqual({ success: true });
      expect(await endpoints()).toBe(0);
    });

    it.each<[string, () => Promise<unknown>, unknown, object]>([
      [
        "an update",
        () =>
          updateWebhookEndpoint({
            id: ENDPOINT_A,
            url: "https://new.example.com/in",
          }),
        { success: true },
        { url: "https://new.example.com/in", enabled: true },
      ],
      [
        "an update by the id in upper case",
        () =>
          updateWebhookEndpoint({
            id: TYPED_ENDPOINT,
            url: "https://new.example.com/in",
          }),
        { success: true },
        { url: "https://new.example.com/in", enabled: true },
      ],
      [
        "a 410 that disables the endpoint",
        () =>
          asOrganizationJob(ORG_A, () =>
            deliverWebhook(
              { deliveryId: DELIVERY, attempt: 1 },
              organizationContext(),
              { fetch: fakeFetch(() => answer(410)).fetch },
            ),
          ),
        "endpoint-disabled",
        { url: "https://hooks.example.com/in", enabled: false },
      ],
    ])(
      "%s waits for the lock of the endpoint",
      async (_label, change, result, changed) => {
        await seedPendingDelivery();
        await signInAs(world.adam, world.orgA);

        const { changing } = await prisma.$transaction(
          async (tx) => {
            await lockForOrganization(
              tx,
              ORG_A,
              "webhooks.endpoint:0190a000-0000-7000-8000-00000000e001",
            );
            const changing = change();
            await untilBlocked(harness, changing);
            expect(await endpointState()).toMatchObject({
              url: "https://hooks.example.com/in",
              enabled: true,
            });
            expect(deliveredEvents()).toEqual([]);
            return { changing };
          },
          { timeout: 15_000 },
        );

        expect(await changing).toEqual(result);
        expect(await endpointState()).toMatchObject(changed);
      },
    );
  });

  describe(`delivery queries on ${harness.store}`, () => {
    async function seedAttempts(): Promise<void> {
      await prisma.webhookAttempt.createMany({
        data: [
          {
            organizationId: ORG_A,
            deliveryId: DELIVERY,
            number: 1,
            startedAt: new Date("2026-12-19T10:00:05.000Z"),
            durationMs: 42,
            statusCode: 500,
            error: "http-status",
            responseSnippet: "oops",
          },
          {
            organizationId: ORG_A,
            deliveryId: DELIVERY,
            number: 2,
            startedAt: new Date("2026-12-19T10:00:10.000Z"),
            durationMs: 15_000,
            error: "timeout",
          },
        ],
      });
    }

    it("list shows the newest 50 deliveries of the endpoint and then the rest", async () => {
      await seedWebhookEndpoint();
      await seedWebhookEvent();
      await prisma.webhookDelivery.createMany({
        data: Array.from({ length: 51 }, (_, index) => ({
          organizationId: ORG_A,
          endpointId: ENDPOINT_A,
          eventId: EVENT_ID,
          sequence: index,
          createdAt: new Date(Date.UTC(2026, 11, 19, 10, index)),
        })),
      });
      await signInAs(world.adam, world.orgA);

      const first = await listWebhookDeliveries({ endpointId: ENDPOINT_A });
      const second = await listWebhookDeliveries({
        endpointId: ENDPOINT_A,
        cursor: first.nextCursor ?? undefined,
      });

      expect(first.items).toHaveLength(50);
      expect(first.items[0]?.createdAt).toEqual(
        new Date("2026-12-19T10:50:00.000Z"),
      );
      expect(first.items[49]?.createdAt).toEqual(
        new Date("2026-12-19T10:01:00.000Z"),
      );
      expect(second.items.map(({ createdAt }) => createdAt)).toEqual([
        new Date("2026-12-19T10:00:00.000Z"),
      ]);
      expect(second.nextCursor).toBeNull();
    });

    it("list of exactly 50 deliveries has no next page", async () => {
      await seedWebhookEndpoint();
      await prisma.webhookDelivery.createMany({
        data: Array.from({ length: 50 }, () => ({
          organizationId: ORG_A,
          endpointId: ENDPOINT_A,
          eventId: null,
        })),
      });
      await signInAs(world.adam, world.orgA);

      const page = await listWebhookDeliveries({ endpointId: ENDPOINT_A });

      expect(page.items).toHaveLength(50);
      expect(page.nextCursor).toBeNull();
    });

    it("list shows only the deliveries of its endpoint", async () => {
      await seedPendingDelivery();
      await seedWebhookEndpoint({ id: ENDPOINT_B });
      await seedWebhookDelivery({
        id: OTHER_DELIVERY,
        endpointId: ENDPOINT_B,
      });
      await signInAs(world.adam, world.orgA);

      const { items } = await listWebhookDeliveries({ endpointId: ENDPOINT_A });

      expect(items.map(({ id }) => id)).toEqual([DELIVERY]);
    });

    it("list orders deliveries of the same moment by id, the highest first", async () => {
      await seedPendingDelivery();
      await seedWebhookDelivery({ id: OTHER_DELIVERY, sequence: 1 });
      await signInAs(world.adam, world.orgA);

      const { items } = await listWebhookDeliveries({ endpointId: ENDPOINT_A });

      expect(items.map(({ id }) => id)).toEqual([OTHER_DELIVERY, DELIVERY]);
    });

    it("list gives an empty page for an endpoint id that is not a uuid", async () => {
      await seedPendingDelivery();
      await signInAs(world.adam, world.orgA);

      expect(await listWebhookDeliveries({ endpointId: "e-1" })).toEqual({
        items: [],
        nextCursor: null,
      });
    });

    it("get returns the attempts by their start and then by their number", async () => {
      await seedPendingDelivery({ attempts: 2 });
      const early = new Date("2026-12-19T10:00:05.000Z");
      const late = new Date("2026-12-19T10:00:10.000Z");
      for (const [number, startedAt] of [
        [1, late],
        [2, early],
        [1, early],
      ] as const) {
        await prisma.webhookAttempt.create({
          data: {
            organizationId: ORG_A,
            deliveryId: DELIVERY,
            durationMs: 42,
            number,
            startedAt,
          },
        });
      }
      await signInAs(world.adam, world.orgA);

      const delivery = await getWebhookDelivery(DELIVERY);

      expect(
        delivery?.attemptLog.map(({ number, startedAt }) => [
          number,
          startedAt,
        ]),
      ).toEqual([
        [1, early],
        [2, early],
        [1, late],
      ]);
    });

    it("get returns the delivery with its attempts and no claim or secret", async () => {
      await seedPendingDelivery({
        attempts: 2,
        lastError: "timeout",
        claimToken: "claim-a",
        claimedUntil: new Date("2026-12-19T10:01:00.000Z"),
      });
      await seedAttempts();
      await signInAs(world.adam, world.orgA);

      const delivery = await getWebhookDelivery(DELIVERY);

      expect(delivery).toMatchObject({
        id: DELIVERY,
        type: "uploads.deleted",
        status: "pending",
        attempts: 2,
        lastError: "timeout",
      });
      expect(delivery?.attemptLog).toEqual([
        {
          number: 1,
          startedAt: new Date("2026-12-19T10:00:05.000Z"),
          durationMs: 42,
          statusCode: 500,
          error: "http-status",
          responseSnippet: "oops",
        },
        {
          number: 2,
          startedAt: new Date("2026-12-19T10:00:10.000Z"),
          durationMs: 15_000,
          statusCode: null,
          error: "timeout",
          responseSnippet: null,
        },
      ]);
      expect(JSON.stringify(delivery)).not.toMatch(/claim|secret|ciphertext/i);
    });

    it.each(["blocked-address", "dns"])(
      "show %s as an unreachable address on the delivery and its attempts",
      async (code) => {
        await seedPendingDelivery({ attempts: 1, lastError: code });
        await prisma.webhookAttempt.create({
          data: {
            organizationId: ORG_A,
            deliveryId: DELIVERY,
            number: 1,
            startedAt: new Date("2026-12-19T10:00:05.000Z"),
            durationMs: 3,
            error: code,
          },
        });
        await signInAs(world.adam, world.orgA);

        const list = await listWebhookDeliveries({ endpointId: ENDPOINT_A });
        const delivery = await getWebhookDelivery(DELIVERY);

        expect(list.items).toMatchObject([
          { id: DELIVERY, lastError: "unreachable-address" },
        ]);
        expect(delivery).toMatchObject({
          lastError: "unreachable-address",
          attemptLog: [{ number: 1, error: "unreachable-address" }],
        });
        expect(JSON.stringify([list, delivery])).not.toContain(`"${code}"`);
      },
    );

    it("get hides how long the lookup of an unreachable address took", async () => {
      await seedPendingDelivery({ attempts: 3, lastError: "timeout" });
      const attempt = { organizationId: ORG_A, deliveryId: DELIVERY };
      await prisma.webhookAttempt.createMany({
        data: [
          {
            ...attempt,
            number: 1,
            startedAt: new Date("2026-12-19T10:00:05.000Z"),
            durationMs: 3,
            error: "blocked-address",
          },
          {
            ...attempt,
            number: 2,
            startedAt: new Date("2026-12-19T10:00:10.000Z"),
            durationMs: 4100,
            error: "dns",
          },
          {
            ...attempt,
            number: 3,
            startedAt: new Date("2026-12-19T10:05:10.000Z"),
            durationMs: 15_000,
            error: "timeout",
          },
        ],
      });
      await signInAs(world.adam, world.orgA);

      const delivery = await getWebhookDelivery(DELIVERY);

      expect(
        delivery?.attemptLog.map(({ error, durationMs }) => [
          error,
          durationMs,
        ]),
      ).toEqual([
        ["unreachable-address", null],
        ["unreachable-address", null],
        ["timeout", 15_000],
      ]);
      expect((await attemptsOf()).map(({ durationMs }) => durationMs)).toEqual([
        3, 4100, 15_000,
      ]);
    });

    it.each([
      ["another organization", ORG_B, ENDPOINT_C],
      ["another endpoint of the organization", ORG_A, ENDPOINT_B],
    ])(
      "list gives an empty page for a cursor of %s",
      async (_label, organizationId, endpointId) => {
        await seedPendingDelivery();
        await seedWebhookDelivery({
          id: "0190a000-0000-7000-8000-00000000d003",
          sequence: 1,
          createdAt: new Date("2026-12-19T09:00:00.000Z"),
        });
        await seedWebhookEndpoint({ id: endpointId, organizationId });
        await seedWebhookDelivery({
          id: OTHER_DELIVERY,
          organizationId,
          endpointId,
          eventId: null,
          createdAt: new Date("2026-12-19T11:00:00.000Z"),
        });
        await signInAs(world.adam, world.orgA);

        expect(
          await listWebhookDeliveries({
            endpointId: ENDPOINT_A,
            cursor: OTHER_DELIVERY,
          }),
        ).toEqual({ items: [], nextCursor: null });
        expect(
          (
            await listWebhookDeliveries({
              endpointId: ENDPOINT_A,
              cursor: DELIVERY,
            })
          ).items.map(({ id }) => id),
        ).toEqual(["0190a000-0000-7000-8000-00000000d003"]);
      },
    );

    it("list names a test message webhooks.test", async () => {
      await seedWebhookEndpoint();
      await seedWebhookDelivery({ eventId: null });
      await signInAs(world.adam, world.orgA);

      const { items } = await listWebhookDeliveries({ endpointId: ENDPOINT_A });

      expect(items).toMatchObject([{ id: DELIVERY, type: "webhooks.test" }]);
      expect(JSON.stringify(items)).not.toMatch(/claim|secret|ciphertext/i);
    });

    it("show nothing of another organization", async () => {
      await seedPendingDelivery();
      await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
      await signInAs(world.bob, world.orgB);

      expect(await listWebhookDeliveries({ endpointId: ENDPOINT_A })).toEqual({
        items: [],
        nextCursor: null,
      });
      expect(await getWebhookDelivery(DELIVERY)).toBeNull();
    });

    it("get returns null for an id that is not a uuid", async () => {
      await signInAs(world.adam, world.orgA);

      expect(await getWebhookDelivery("d-1")).toBeNull();
    });

    it("are not found for a member and need a session", async () => {
      await seedPendingDelivery();
      const list = () => listWebhookDeliveries({ endpointId: ENDPOINT_A });

      await expect(list()).rejects.toThrow("NEXT_REDIRECT");
      await expect(getWebhookDelivery(DELIVERY)).rejects.toThrow(
        "NEXT_REDIRECT",
      );

      await signInAs(world.carol, world.orgA);
      await expect(list()).rejects.toThrow("NEXT_NOT_FOUND");
      await expect(getWebhookDelivery(DELIVERY)).rejects.toThrow(
        "NEXT_NOT_FOUND",
      );
    });
  });
}
