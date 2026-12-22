import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { SafeFetchError, type SafeFetchResult } from "@/shared/lib/outbound";
import { JobPayloadError } from "@/shared/lib/jobs/runtime";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { verifyWebhook } from "@/shared/lib/signing";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { captureLogs, type LogCapture } from "@/test/logs";
import { deliverWebhook } from "../services/deliver";
import { recoverStalledDeliveries } from "../services/recover";
import {
  answer,
  asOrganizationJob,
  asSystemJob,
  attemptsOf,
  atTime,
  BODY_OF_EVENT,
  DELIVERY,
  deliveryRow,
  ENDPOINT_A,
  ENDPOINT_B,
  ENDPOINT_C,
  endpointState,
  enqueuedJobs,
  enqueuedMails,
  enqueuedSubscribers,
  EVENT_ID,
  fakeFetch,
  middle,
  ORG_A,
  ORG_B,
  organizationContext,
  OTHER_DELIVERY,
  PREVIOUS_SECRET,
  resetDeliveryWorld,
  SECRET,
  seedPendingDelivery,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  seedWebhookEvent,
  stalledFetch,
  systemContext,
  untilBlocked,
  type DeliveryHarness,
  type FetchCall,
} from "./delivery-world-fixture";
import { disableAutomatically } from "./disable-endpoint-fixture";
import { queueProbe } from "./queue-probe-fixture";
import { deliveredEvents, webhooksProbe } from "./webhooks-registry-fixture";

const NUL = "\u0000";
const LONE_SURROGATE = "\ud83d";
const REPLACEMENT = "\ufffd";
const CLAIM_LOST = "webhook result discarded: claim lost";
const NOTICE_NOT_SENT = "webhook endpoint notice was not sent";
const DEAD_ADDRESS = "10.0.0.5";
const LEASES = [
  "0190a000-0000-7000-8000-00000000c001",
  "0190a000-0000-7000-8000-00000000c002",
  "0190a000-0000-7000-8000-00000000c003",
  "0190a000-0000-7000-8000-00000000c004",
  "0190a000-0000-7000-8000-00000000c005",
];

type Io = NonNullable<Parameters<typeof deliverWebhook>[2]>;

interface JobOptions {
  attempt?: number;
  deliveryId?: string;
  organizationId?: string;
  signal?: AbortSignal;
  claimToken?: string;
  random?: () => number;
}

function deliver(fetch: Io["fetch"], options: JobOptions = {}) {
  const {
    attempt = 1,
    deliveryId = DELIVERY,
    organizationId = ORG_A,
    signal,
    claimToken = "claim-a",
    random = middle,
  } = options;
  return asOrganizationJob(organizationId, () =>
    deliverWebhook(
      { deliveryId, attempt },
      organizationContext({ organizationId, signal }),
      {
        fetch,
        now: () => new Date(),
        random,
        newId: () => claimToken,
      },
    ),
  );
}

function recover() {
  return asSystemJob(() =>
    recoverStalledDeliveries({ stalledForMs: 600_000 }, systemContext()),
  );
}

function disableAsGone() {
  return disableAutomatically("gone");
}

function autoDisableAudits() {
  return webhooksProbe.audits.filter(
    ({ action }) => action === "webhook.endpoint_auto_disabled",
  );
}

function acceptedWith(secret: string, call: FetchCall | undefined) {
  return verifyWebhook({
    secrets: [secret],
    headers: call?.init.headers ?? {},
    body: call?.init.body ?? "",
    now: () => 1797674405,
  });
}

async function seedLeases(
  claimedUntil: string,
  howMany: number,
  organizationId = ORG_A,
): Promise<void> {
  const statuses = ["pending", "canceled", "succeeded", "failed", "pending"];
  await seedWebhookEndpoint({ id: ENDPOINT_B, organizationId });
  for (const [index, id] of LEASES.slice(0, howMany).entries()) {
    await seedWebhookDelivery({
      id,
      organizationId,
      endpointId: ENDPOINT_B,
      eventId: null,
      status: statuses[index],
      claimToken: `lease-${index}`,
      claimedUntil: new Date(claimedUntil),
    });
  }
}

async function seedFailingEndpoint(
  overrides: Parameters<typeof seedWebhookEndpoint>[0] = {},
): Promise<void> {
  await seedWebhookEndpoint({
    consecutiveFailures: 19,
    firstFailureAt: new Date("2026-12-13T09:00:00.000Z"),
    lastSuccessAt: new Date("2026-12-10T10:00:00.000Z"),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    ...overrides,
  });
  await seedWebhookEvent();
  await seedWebhookDelivery();
}

async function seedWaiting(
  howMany: number,
  overrides: Parameters<typeof seedWebhookDelivery>[0] = {},
): Promise<void> {
  const { organizationId = ORG_A, endpointId = ENDPOINT_B } = overrides;
  await prisma.webhookDelivery.createMany({
    data: Array.from({ length: howMany }, () => ({
      eventId: null,
      status: "pending",
      nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
      ...overrides,
      organizationId,
      endpointId,
    })),
  });
}

function changeEndpoint(data: { url?: string; description?: string }) {
  return prisma.webhookEndpoint.updateMany({
    where: { id: ENDPOINT_A, organizationId: ORG_A },
    data,
  });
}

export function describeDeliver(harness: DeliveryHarness): void {
  describe(`deliverWebhook on ${harness.store}`, () => {
    let mail: MailCapture;
    let logs: LogCapture;

    beforeEach(async () => {
      await resetDeliveryWorld(harness);
      atTime("2026-12-19T10:00:05.000Z");
      mail = captureMail();
      logs = captureLogs();
    });

    const logged = (wanted: string) =>
      logs.records
        .filter(({ message }) => message === wanted)
        .map(({ level, attributes }) => ({ level, attributes }));

    afterEach(() => {
      logs.restore();
      mail.restore();
      vi.useRealTimers();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    describe("a 2xx answer", () => {
      it("ends the delivery as succeeded and clears the failures of the endpoint", async () => {
        await seedWebhookEndpoint({
          consecutiveFailures: 3,
          firstFailureAt: new Date("2026-12-19T09:00:00.000Z"),
        });
        await seedWebhookEvent();
        await seedWebhookDelivery();
        const { fetch, calls } = fakeFetch(() =>
          answer(204, { durationMs: 77 }),
        );

        expect(await deliver(fetch)).toBe("succeeded");

        expect(calls).toHaveLength(1);
        expect(await deliveryRow()).toMatchObject({
          status: "succeeded",
          attempts: 1,
          nextAttemptAt: null,
          lastStatusCode: 204,
          lastError: null,
          claimToken: null,
          claimedUntil: null,
        });
        expect(await attemptsOf()).toMatchObject([
          {
            number: 1,
            startedAt: new Date("2026-12-19T10:00:05.000Z"),
            durationMs: 77,
            statusCode: 204,
            error: null,
          },
        ]);
        expect(await endpointState()).toMatchObject({
          enabled: true,
          consecutiveFailures: 0,
          firstFailureAt: null,
          lastSuccessAt: new Date("2026-12-19T10:00:05.000Z"),
        });
        expect(enqueuedJobs()).toEqual([]);
      });

      it("posts the signed event to the address of the endpoint under the policy of the app", async () => {
        await seedPendingDelivery();
        const { fetch, calls } = fakeFetch(() => answer(204));

        await deliver(fetch);

        expect(calls).toHaveLength(1);
        expect(calls[0]?.url).toBe("https://hooks.example.com/in");
        expect(calls[0]?.policy).toEqual({
          allowedHosts: ["*.example.com"],
          allowHttp: true,
        });
        expect(calls[0]?.init).toMatchObject({
          method: "POST",
          body: BODY_OF_EVENT,
        });
        expect(calls[0]?.init.headers).toEqual({
          "content-type": "application/json",
          "user-agent": "GatoJS-Webhooks/1",
          "webhook-id": "0190a000-0000-7000-8000-000000000001",
          "webhook-timestamp": "1797674405",
          "webhook-signature": expect.stringMatching(/^v1,[A-Za-z0-9+/]{43}=$/),
        });
        expect(acceptedWith(SECRET, calls[0])).toEqual({ ok: true });
        expect(acceptedWith(PREVIOUS_SECRET, calls[0])).toEqual({
          ok: false,
          problem: "signature",
        });
      });

      it.each([
        ["still valid", "2026-12-19T10:00:06.000Z", { ok: true }],
        [
          "expired",
          "2026-12-19T10:00:05.000Z",
          { ok: false, problem: "signature" },
        ],
      ])(
        "with a previous secret that is %s",
        async (_label, previousSecretExpiresAt, previous) => {
          await seedWebhookEndpoint({
            id: ENDPOINT_B,
            secret: PREVIOUS_SECRET,
          });
          const { secretCiphertext } = await endpointState(ENDPOINT_B);
          await seedWebhookEndpoint({
            previousSecretCiphertext: secretCiphertext,
            previousSecretExpiresAt: new Date(previousSecretExpiresAt),
          });
          await seedWebhookEvent();
          await seedWebhookDelivery();
          const { fetch, calls } = fakeFetch(() => answer(200));

          await deliver(fetch);

          expect(acceptedWith(SECRET, calls[0])).toEqual({ ok: true });
          expect(acceptedWith(PREVIOUS_SECRET, calls[0])).toEqual(previous);
        },
      );

      it.each([200, 299])("%i is a success", async (status) => {
        await seedPendingDelivery();

        expect(await deliver(fakeFetch(() => answer(status)).fetch)).toBe(
          "succeeded",
        );
      });
    });

    describe("a failed attempt", () => {
      it("is recorded and retried by the schedule in the same transaction", async () => {
        await seedPendingDelivery();

        expect(await deliver(fakeFetch(() => answer(500)).fetch)).toBe(
          "retry-scheduled",
        );

        expect(enqueuedJobs()).toEqual([
          {
            organizationId: ORG_A,
            name: "webhooks.deliver",
            payload: { deliveryId: DELIVERY, attempt: 2 },
            jobKey: "0190a000-0000-7000-8000-00000000d001:2",
            delayMs: 5000,
            inTransaction: true,
          },
        ]);
        expect(await attemptsOf()).toMatchObject([
          { number: 1, statusCode: 500, error: "http-status" },
        ]);
        expect(await deliveryRow()).toMatchObject({
          status: "pending",
          attempts: 1,
          nextAttemptAt: new Date("2026-12-19T10:00:10.000Z"),
          lastStatusCode: 500,
          lastError: "http-status",
          claimToken: null,
          claimedUntil: null,
        });
        expect(await endpointState()).toMatchObject({
          enabled: true,
          consecutiveFailures: 1,
          firstFailureAt: new Date("2026-12-19T10:00:05.000Z"),
          lastSuccessAt: null,
        });
      });

      it("keeps the time of the first failure", async () => {
        await seedWebhookEndpoint({
          consecutiveFailures: 1,
          firstFailureAt: new Date("2026-12-19T09:00:00.000Z"),
        });
        await seedWebhookEvent();
        await seedWebhookDelivery({ attempts: 1 });

        await deliver(fakeFetch(() => answer(500)).fetch, { attempt: 2 });

        expect(await endpointState()).toMatchObject({
          consecutiveFailures: 2,
          firstFailureAt: new Date("2026-12-19T09:00:00.000Z"),
        });
        expect(enqueuedJobs()).toMatchObject([
          {
            payload: { deliveryId: DELIVERY, attempt: 3 },
            jobKey: "0190a000-0000-7000-8000-00000000d001:3",
            delayMs: 300_000,
          },
        ]);
      });

      it("is retried a last time a day after attempt 9", async () => {
        await seedPendingDelivery({ attempts: 8 });

        expect(
          await deliver(fakeFetch(() => answer(500)).fetch, { attempt: 9 }),
        ).toBe("retry-scheduled");

        expect(enqueuedJobs()).toMatchObject([
          {
            payload: { deliveryId: DELIVERY, attempt: 10 },
            jobKey: "0190a000-0000-7000-8000-00000000d001:10",
            delayMs: 86_400_000,
          },
        ]);
      });

      it("ends the delivery as failed on attempt 10", async () => {
        await seedPendingDelivery({ attempts: 9 });

        expect(
          await deliver(fakeFetch(() => answer(500)).fetch, { attempt: 10 }),
        ).toBe("failed");

        expect(enqueuedJobs()).toEqual([]);
        expect(await deliveryRow()).toMatchObject({
          status: "failed",
          attempts: 10,
          nextAttemptAt: null,
          lastStatusCode: 500,
          lastError: "http-status",
        });
        expect(await attemptsOf()).toMatchObject([{ number: 10 }]);
      });

      it.each([
        ["199", 199, "http-status"],
        ["300", 300, "redirect"],
        ["301", 301, "redirect"],
        ["302", 302, "redirect"],
        ["399", 399, "redirect"],
        ["400", 400, "http-status"],
        ["404", 404, "http-status"],
        ["429", 429, "http-status"],
      ])("%s is retried", async (_label, status, error) => {
        await seedPendingDelivery();

        expect(await deliver(fakeFetch(() => answer(status)).fetch)).toBe(
          "retry-scheduled",
        );

        expect(await attemptsOf()).toMatchObject([
          { number: 1, statusCode: status, error },
        ]);
        expect(enqueuedJobs()).toHaveLength(1);
      });

      it.each(["timeout", "connect", "tls"] as const)(
        "without an answer because of %s is retried",
        async (code) => {
          await seedPendingDelivery();
          const { fetch } = fakeFetch(() => {
            throw new SafeFetchError(code);
          });

          expect(await deliver(fetch)).toBe("retry-scheduled");

          expect(await attemptsOf()).toMatchObject([
            { number: 1, statusCode: null, error: code },
          ]);
          expect(await deliveryRow()).toMatchObject({
            status: "pending",
            lastError: code,
            lastStatusCode: null,
          });
          expect(enqueuedJobs()).toHaveLength(1);
        },
      );

      it.each(["blocked-address", "dns"] as const)(
        "for %s is retried on the same schedule and keeps its code for operators",
        async (code) => {
          await seedPendingDelivery();
          const { fetch } = fakeFetch(() => {
            throw new SafeFetchError(code);
          });

          expect(await deliver(fetch)).toBe("retry-scheduled");

          expect(enqueuedJobs()).toMatchObject([
            {
              payload: { deliveryId: DELIVERY, attempt: 2 },
              jobKey: "0190a000-0000-7000-8000-00000000d001:2",
              delayMs: 5000,
            },
          ]);
          expect(await deliveryRow()).toMatchObject({
            status: "pending",
            attempts: 1,
            nextAttemptAt: new Date("2026-12-19T10:00:10.000Z"),
            lastStatusCode: null,
            lastError: code,
          });
          expect(await attemptsOf()).toMatchObject([
            { number: 1, statusCode: null, error: code },
          ]);
          expect(await endpointState()).toMatchObject({
            enabled: true,
            consecutiveFailures: 1,
          });
        },
      );

      it.each(["blocked-address", "dns"] as const)(
        "for %s ends the delivery as failed on attempt 10",
        async (code) => {
          await seedPendingDelivery({ attempts: 9 });
          const { fetch } = fakeFetch(() => {
            throw new SafeFetchError(code);
          });

          expect(await deliver(fetch, { attempt: 10 })).toBe("failed");

          expect(await deliveryRow()).toMatchObject({
            status: "failed",
            attempts: 10,
            lastError: code,
          });
          expect(enqueuedJobs()).toEqual([]);
        },
      );

      it("changes nothing when the next attempt can't be enqueued", async () => {
        await seedPendingDelivery();
        queueProbe.failure = new Error("queue down");

        await expect(
          deliver(fakeFetch(() => answer(500)).fetch),
        ).rejects.toThrow("queue down");

        expect(await attemptsOf()).toEqual([]);
        expect(await deliveryRow()).toMatchObject({
          status: "pending",
          attempts: 0,
          nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
        });
        expect(await endpointState()).toMatchObject({ consecutiveFailures: 0 });

        queueProbe.failure = null;
        vi.setSystemTime(new Date("2026-12-19T10:11:05.000Z"));
        expect(await recover()).toEqual({ requeued: 1 });
        expect(enqueuedJobs()).toEqual([
          {
            organizationId: ORG_A,
            name: "webhooks.deliver",
            payload: { deliveryId: DELIVERY, attempt: 1 },
            jobKey:
              "0190a000-0000-7000-8000-00000000d001:1:recovered:1797674400000",
            delayMs: 0,
            inTransaction: true,
          },
        ]);
        expect(await recover()).toEqual({ requeued: 0 });
        expect(enqueuedJobs()).toHaveLength(1);
      });
    });

    describe("Retry-After", () => {
      it.each([
        ["120", 120_000, "2026-12-19T10:02:05.000Z"],
        ["Sat, 19 Dec 2026 10:02:05 GMT", 120_000, "2026-12-19T10:02:05.000Z"],
        ["Sat, 19 Dec 2026 09:00:00 GMT", 5000, "2026-12-19T10:00:10.000Z"],
        ["soon", 5000, "2026-12-19T10:00:10.000Z"],
        ["-5", 5000, "2026-12-19T10:00:10.000Z"],
        ["604800", 86_400_000, "2026-12-20T10:00:05.000Z"],
      ])("%s waits %i ms", async (retryAfter, delayMs, nextAttemptAt) => {
        await seedPendingDelivery();
        const { fetch } = fakeFetch(() =>
          answer(503, { headers: { "retry-after": retryAfter } }),
        );

        expect(await deliver(fetch)).toBe("retry-scheduled");

        expect(enqueuedJobs()).toMatchObject([{ delayMs }]);
        expect(await deliveryRow()).toMatchObject({
          nextAttemptAt: new Date(nextAttemptAt),
        });
      });
    });

    describe("410 Gone", () => {
      it("disables the endpoint, cancels its other deliveries and tells the owner and the admin", async () => {
        await seedPendingDelivery();
        await seedWebhookDelivery({ id: OTHER_DELIVERY, sequence: 1 });

        expect(await deliver(fakeFetch(() => answer(410)).fetch)).toBe(
          "endpoint-disabled",
        );

        expect(await endpointState()).toMatchObject({
          enabled: false,
          disabledReason: "gone",
          disabledAt: new Date("2026-12-19T10:00:05.000Z"),
        });
        expect(await deliveryRow()).toMatchObject({
          status: "failed",
          attempts: 1,
          lastStatusCode: 410,
          claimToken: null,
        });
        expect(await deliveryRow(OTHER_DELIVERY)).toMatchObject({
          status: "canceled",
        });
        expect(await attemptsOf()).toMatchObject([
          { number: 1, statusCode: 410 },
        ]);
        expect(enqueuedJobs()).toEqual([]);
        expect(mail.sent.map(({ to }) => to).sort()).toEqual([
          "adam@a.example",
          "alice@a.example",
        ]);
        expect(enqueuedMails()).toEqual([
          {
            organizationId: ORG_A,
            to: "adam@a.example",
            inTransaction: true,
          },
          {
            organizationId: ORG_A,
            to: "alice@a.example",
            inTransaction: true,
          },
        ]);
        expect(mail.sent[0]).toMatchObject({
          templateId: "webhooks.endpoint-disabled",
          subject: "Webhook „ERP” został wyłączony",
          organizationId: ORG_A,
          props: {
            description: "ERP",
            host: "hooks.example.com",
            url: "http://localhost:3000/webhooks/0190a000-0000-7000-8000-00000000e001",
          },
        });
        expect(deliveredEvents()).toEqual([
          {
            name: "webhooks.endpoint-disabled",
            payload: { endpointId: ENDPOINT_A, reason: "gone" },
          },
        ]);
        expect(webhooksProbe.delivered).toMatchObject([
          { organizationId: ORG_A, actorUserId: null },
        ]);
        expect(autoDisableAudits()).toMatchObject([
          {
            organizationId: ORG_A,
            actorUserId: null,
            newData: { reason: "gone" },
          },
        ]);
        expect(logged(NOTICE_NOT_SENT)).toEqual([]);
      });

      it("queues the subscribers of the event in the transaction of the result", async () => {
        await seedPendingDelivery();

        await deliver(fakeFetch(() => answer(410)).fetch);

        expect(enqueuedSubscribers()).toEqual([
          {
            organizationId: ORG_A,
            payload: {
              event: "webhooks.endpoint-disabled",
              data: { endpointId: ENDPOINT_A, reason: "gone" },
            },
            inTransaction: true,
          },
        ]);
      });

      it("leaves the endpoint enabled when a subscriber of the event can't be enqueued", async () => {
        await seedPendingDelivery();
        queueProbe.subscriberFailure = new Error("queue down");

        await expect(
          deliver(fakeFetch(() => answer(410)).fetch),
        ).rejects.toThrow("queue down");

        expect(await endpointState()).toMatchObject({
          enabled: true,
          disabledReason: null,
          consecutiveFailures: 0,
        });
        expect(await deliveryRow()).toMatchObject({
          status: "pending",
          attempts: 0,
        });
        expect(await attemptsOf()).toEqual([]);
        expect(deliveredEvents()).toEqual([]);
        expect(autoDisableAudits()).toEqual([]);
      });

      it("is mailed as an answer of the receiver, without a number of days", async () => {
        await seedPendingDelivery();

        await deliver(fakeFetch(() => answer(410)).fetch);

        expect(mail.sent).toHaveLength(2);
        expect(mail.sent[0]?.props).toMatchObject({ days: null });
        expect(mail.sent[0]?.text).toContain("410 Gone");
        expect(mail.sent[0]?.text).not.toContain("null");
      });

      it("disables the endpoint also when the queue refuses the mail", async () => {
        await seedPendingDelivery();
        queueProbe.failure = new JobPayloadError("too large", "too-large");

        expect(await deliver(fakeFetch(() => answer(410)).fetch)).toBe(
          "endpoint-disabled",
        );

        expect(await endpointState()).toMatchObject({ enabled: false });
        expect(mail.sent.map(({ error }) => error)).toEqual([
          "mail.too-large",
          "mail.too-large",
        ]);
        expect(logged(NOTICE_NOT_SENT)).toEqual([
          {
            level: "error",
            attributes: { organizationId: ORG_A, code: "mail.too-large" },
          },
          {
            level: "error",
            attributes: { organizationId: ORG_A, code: "mail.too-large" },
          },
        ]);
      });
    });

    describe("repeated failures", () => {
      it("disable the endpoint after 20 failures that began 6 days ago", async () => {
        await seedFailingEndpoint();
        await seedWebhookDelivery({ id: OTHER_DELIVERY, sequence: 1 });
        vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));

        expect(await deliver(fakeFetch(() => answer(500)).fetch)).toBe(
          "endpoint-disabled",
        );

        expect(await endpointState()).toMatchObject({
          enabled: false,
          disabledReason: "failures",
          consecutiveFailures: 20,
        });
        expect(await deliveryRow()).toMatchObject({
          status: "canceled",
          attempts: 1,
        });
        expect(await deliveryRow(OTHER_DELIVERY)).toMatchObject({
          status: "canceled",
        });
        expect(deliveredEvents()).toEqual([
          {
            name: "webhooks.endpoint-disabled",
            payload: { endpointId: ENDPOINT_A, reason: "failures" },
          },
        ]);
        expect(autoDisableAudits()).toMatchObject([
          {
            organizationId: ORG_A,
            actorUserId: null,
            entityType: "webhook_endpoint",
            entityId: ENDPOINT_A,
          },
        ]);
        expect(mail.sent.map(({ to }) => to).sort()).toEqual([
          "adam@a.example",
          "alice@a.example",
        ]);
        expect(mail.sent[0]?.props).toMatchObject({
          days: 6,
          error: "http-status",
        });
        expect(mail.sent[0]?.text).not.toContain("410 Gone");
      });

      it.each(["blocked-address", "dns"] as const)(
        "for %s are mailed as an unreachable address",
        async (code) => {
          await seedFailingEndpoint();
          const { fetch } = fakeFetch(() => {
            throw new SafeFetchError(code);
          });

          expect(await deliver(fetch)).toBe("endpoint-disabled");

          expect(mail.sent).toHaveLength(2);
          expect(mail.sent.map(({ props }) => props)).toMatchObject([
            { error: "unreachable-address" },
            { error: "unreachable-address" },
          ]);
          expect(JSON.stringify(mail.sent)).not.toContain("blocked-address");
        },
      );

      it.each([
        ["redirect", () => answer(302)],
        ...(["timeout", "connect", "tls", "response-too-large"] as const).map(
          (code): [string, () => SafeFetchResult] => [
            code,
            () => {
              throw new SafeFetchError(code);
            },
          ],
        ),
      ])("for %s are mailed under this code", async (code, respond) => {
        await seedFailingEndpoint();

        expect(await deliver(fakeFetch(respond).fetch)).toBe(
          "endpoint-disabled",
        );

        expect(mail.sent.map(({ props }) => props)).toMatchObject([
          { error: code },
          { error: code },
        ]);
      });

      it.each([
        [
          "4 days ago, 18 days after the last success",
          "2026-12-15T10:00:00.000Z",
          "2026-12-01T10:00:00.000Z",
        ],
        [
          "a minute ago, 10 days after the last success",
          "2026-12-19T09:59:00.000Z",
          "2026-12-09T10:00:00.000Z",
        ],
        ["4 days ago, without any success", "2026-12-15T10:00:00.000Z", null],
      ])(
        "keep the endpoint enabled when they began %s",
        async (_label, firstFailureAt, lastSuccessAt) => {
          await seedFailingEndpoint({
            firstFailureAt: new Date(firstFailureAt),
            lastSuccessAt:
              lastSuccessAt === null ? null : new Date(lastSuccessAt),
            createdAt: new Date("2026-11-01T00:00:00.000Z"),
          });
          vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));

          expect(await deliver(fakeFetch(() => answer(500)).fetch)).toBe(
            "retry-scheduled",
          );

          expect(await endpointState()).toMatchObject({
            enabled: true,
            disabledReason: null,
            consecutiveFailures: 20,
            firstFailureAt: new Date(firstFailureAt),
          });
          expect(deliveredEvents()).toEqual([]);
          expect(autoDisableAudits()).toEqual([]);
          expect(mail.sent).toEqual([]);
        },
      );

      it("start a new series after a success", async () => {
        await seedFailingEndpoint();
        await seedWebhookDelivery({ id: OTHER_DELIVERY, sequence: 1 });

        expect(await deliver(fakeFetch(() => answer(204)).fetch)).toBe(
          "succeeded",
        );
        expect(await endpointState()).toMatchObject({
          consecutiveFailures: 0,
          firstFailureAt: null,
        });

        vi.setSystemTime(new Date("2026-12-19T10:00:30.000Z"));
        expect(
          await deliver(fakeFetch(() => answer(500)).fetch, {
            deliveryId: OTHER_DELIVERY,
          }),
        ).toBe("retry-scheduled");
        expect(await endpointState()).toMatchObject({
          enabled: true,
          consecutiveFailures: 1,
          firstFailureAt: new Date("2026-12-19T10:00:30.000Z"),
        });
      });
    });

    describe("a secret that can't be used", () => {
      const removeDataKey = async () => {
        await prisma.organizationDataKey.deleteMany({
          where: { organizationId: ORG_A },
        });
      };
      const storeMalformedSecret = async () => {
        await seedWebhookEndpoint({ id: ENDPOINT_B, secret: "no-prefix" });
        const { secretCiphertext } = await endpointState(ENDPOINT_B);
        await prisma.webhookEndpoint.updateMany({
          where: { id: ENDPOINT_A, organizationId: ORG_A },
          data: { secretCiphertext },
        });
      };

      it.each([
        [
          "to decrypt",
          removeDataKey,
          "has no data key",
          "OrganizationDataKeyMissingError",
        ],
        ["to sign with", storeMalformedSecret, "followed by base64", "Error"],
      ])(
        "%s is a recorded attempt that is retried and not held against the endpoint",
        async (_label, breakSecret, thrownText, errorName) => {
          await seedFailingEndpoint();
          await breakSecret();
          const before = await endpointState();
          const { fetch, calls } = fakeFetch(() => answer(204));

          expect(await deliver(fetch)).toBe("retry-scheduled");

          expect(calls).toEqual([]);
          expect(await attemptsOf()).toMatchObject([
            {
              number: 1,
              startedAt: new Date("2026-12-19T10:00:05.000Z"),
              statusCode: null,
              error: "secret-unreadable",
              responseSnippet: null,
            },
          ]);
          expect(await deliveryRow()).toMatchObject({
            status: "pending",
            attempts: 1,
            nextAttemptAt: new Date("2026-12-19T10:00:10.000Z"),
            lastStatusCode: null,
            lastError: "secret-unreadable",
            claimToken: null,
            claimedUntil: null,
          });
          expect(enqueuedJobs()).toEqual([
            {
              organizationId: ORG_A,
              name: "webhooks.deliver",
              payload: { deliveryId: DELIVERY, attempt: 2 },
              jobKey: "0190a000-0000-7000-8000-00000000d001:2",
              delayMs: 5000,
              inTransaction: true,
            },
          ]);
          expect(await endpointState()).toEqual(before);
          expect(mail.sent).toEqual([]);
          expect(logged("webhook secret could not be used")).toEqual([
            {
              level: "error",
              attributes: {
                deliveryId: DELIVERY,
                endpointId: ENDPOINT_A,
                errorName,
              },
            },
          ]);
          const kept = JSON.stringify([
            logs.records,
            await deliveryRow(),
            await attemptsOf(),
            enqueuedJobs(),
          ]);
          expect(kept).not.toContain(thrownText);
        },
      );

      it("ends the delivery as failed on attempt 10", async () => {
        await seedPendingDelivery({ attempts: 9 });
        await removeDataKey();
        const { fetch, calls } = fakeFetch(() => answer(204));

        expect(await deliver(fetch, { attempt: 10 })).toBe("failed");

        expect(calls).toEqual([]);
        expect(await deliveryRow()).toMatchObject({
          status: "failed",
          attempts: 10,
          nextAttemptAt: null,
          lastError: "secret-unreadable",
        });
        expect(await attemptsOf()).toMatchObject([
          { number: 10, error: "secret-unreadable" },
        ]);
        expect(await endpointState()).toMatchObject({
          enabled: true,
          consecutiveFailures: 0,
          firstFailureAt: null,
        });
        expect(enqueuedJobs()).toEqual([]);
      });
    });

    describe("next to another endpoint of the organization", () => {
      const OTHER_URL = "https://other.example.com/in";

      beforeEach(async () => {
        await seedWebhookEndpoint({
          id: ENDPOINT_B,
          url: OTHER_URL,
          consecutiveFailures: 7,
        });
        await seedPendingDelivery();
      });

      it.each([
        [
          500,
          {
            consecutiveFailures: 1,
            firstFailureAt: new Date("2026-12-19T10:00:05.000Z"),
            lastSuccessAt: null,
          },
        ],
        [
          204,
          {
            consecutiveFailures: 0,
            firstFailureAt: null,
            lastSuccessAt: new Date("2026-12-19T10:00:05.000Z"),
          },
        ],
      ])(
        "a %i counts only for the endpoint of the delivery",
        async (status, health) => {
          await deliver(fakeFetch(() => answer(status)).fetch);

          expect(await endpointState(ENDPOINT_A)).toMatchObject(health);
          expect(await endpointState(ENDPOINT_B)).toMatchObject({
            url: OTHER_URL,
            enabled: true,
            consecutiveFailures: 7,
            firstFailureAt: null,
            lastSuccessAt: null,
          });
        },
      );
    });

    describe("an endpoint that changes during the call", () => {
      const sendWhileChanged = async (
        status: number,
        change: Parameters<typeof changeEndpoint>[0],
        attempt = 1,
      ) => {
        const slow = stalledFetch();
        const running = deliver(slow.fetch, { attempt });
        await slow.hasStarted;
        await changeEndpoint(change);
        slow.respond(answer(status));
        return running;
      };
      const NEW_ADDRESS = { url: "https://new.example.com/in" };

      it.each([
        [
          500,
          "retry-scheduled",
          { status: "pending", attempts: 1, lastError: "http-status" },
        ],
        [
          410,
          "retry-scheduled",
          { status: "pending", attempts: 1, lastError: "http-status" },
        ],
        [
          204,
          "succeeded",
          { status: "succeeded", attempts: 1, lastError: null },
        ],
      ])(
        "to a new address keeps the %i of the old one away from its health",
        async (status, outcome, delivery) => {
          await seedFailingEndpoint();
          await seedWebhookDelivery({ id: OTHER_DELIVERY, sequence: 1 });

          expect(await sendWhileChanged(status, NEW_ADDRESS)).toBe(outcome);

          expect(await deliveryRow()).toMatchObject({
            ...delivery,
            lastStatusCode: status,
            claimToken: null,
          });
          expect(await attemptsOf()).toMatchObject([
            { number: 1, statusCode: status },
          ]);
          expect(await endpointState()).toMatchObject({
            url: "https://new.example.com/in",
            enabled: true,
            disabledReason: null,
            consecutiveFailures: 19,
            firstFailureAt: new Date("2026-12-13T09:00:00.000Z"),
            lastSuccessAt: new Date("2026-12-10T10:00:00.000Z"),
          });
          expect(await deliveryRow(OTHER_DELIVERY)).toMatchObject({
            status: "pending",
          });
          expect(deliveredEvents()).toEqual([]);
          expect(mail.sent).toEqual([]);
        },
      );

      it("to a new address retries a 410 of the old one at the new one", async () => {
        await seedPendingDelivery();
        await sendWhileChanged(410, NEW_ADDRESS);

        expect(enqueuedJobs()).toMatchObject([
          {
            payload: { deliveryId: DELIVERY, attempt: 2 },
            jobKey: "0190a000-0000-7000-8000-00000000d001:2",
            delayMs: 5000,
            inTransaction: true,
          },
        ]);
        expect(await deliveryRow()).toMatchObject({
          nextAttemptAt: new Date("2026-12-19T10:00:10.000Z"),
        });
        const { fetch, calls } = fakeFetch(() => answer(204));
        expect(await deliver(fetch, { attempt: 2 })).toBe("succeeded");
        expect(calls.map(({ url }) => url)).toEqual([
          "https://new.example.com/in",
        ]);
      });

      it("to a new address ends the delivery as failed after a 410 on attempt 10", async () => {
        await seedPendingDelivery({ attempts: 9 });

        expect(await sendWhileChanged(410, NEW_ADDRESS, 10)).toBe("failed");

        expect(await deliveryRow()).toMatchObject({
          status: "failed",
          attempts: 10,
        });
        expect(await endpointState()).toMatchObject({ enabled: true });
        expect(enqueuedJobs()).toEqual([]);
      });

      it("only in its description still counts the answer", async () => {
        await seedPendingDelivery();

        expect(await sendWhileChanged(410, { description: "ERP 2" })).toBe(
          "endpoint-disabled",
        );

        expect(await endpointState()).toMatchObject({
          enabled: false,
          disabledReason: "gone",
          consecutiveFailures: 1,
        });
      });
    });

    describe("the log of a finished job", () => {
      const refusal = () => deliver(fakeFetch(() => answer(500)).fetch);

      it.each<[string, number, () => Promise<unknown>]>([
        [
          "succeeded",
          1,
          async () => {
            await seedPendingDelivery();
            return deliver(fakeFetch(() => answer(204)).fetch);
          },
        ],
        [
          "retry-scheduled",
          1,
          async () => {
            await seedPendingDelivery();
            return refusal();
          },
        ],
        [
          "failed",
          10,
          async () => {
            await seedPendingDelivery({ attempts: 9 });
            return deliver(fakeFetch(() => answer(500)).fetch, {
              attempt: 10,
            });
          },
        ],
        [
          "endpoint-disabled",
          1,
          async () => {
            await seedPendingDelivery();
            return deliver(fakeFetch(() => answer(410)).fetch);
          },
        ],
        [
          "canceled",
          1,
          async () => {
            await seedWebhookEndpoint({ enabled: false });
            await seedWebhookEvent();
            await seedWebhookDelivery();
            return refusal();
          },
        ],
        [
          "deferred",
          1,
          async () => {
            await seedPendingDelivery();
            await seedLeases("2026-12-19T10:00:30.000Z", 5);
            return refusal();
          },
        ],
        [
          "stale",
          1,
          async () => {
            await seedPendingDelivery({ status: "succeeded" });
            return refusal();
          },
        ],
        [
          "stale",
          1,
          async () => {
            await seedPendingDelivery();
            const controller = new AbortController();
            const slow = stalledFetch();
            const running = deliver(slow.fetch, { signal: controller.signal });
            await slow.hasStarted;
            controller.abort(new Error("webhooks.deliver timed out"));
            slow.respond(answer(204));
            return running;
          },
        ],
      ])(
        "names the outcome %s of attempt %i once, without the address",
        async (outcome, attempt, run) => {
          expect(await run()).toBe(outcome);

          expect(logged("webhook delivery finished")).toEqual([
            {
              level: "info",
              attributes: {
                deliveryId: "0190a000-0000-7000-8000-00000000d001",
                attempt,
                outcome,
              },
            },
          ]);
          expect(logged(CLAIM_LOST)).toEqual([]);
          expect(JSON.stringify(logs.records)).not.toContain(
            "hooks.example.com",
          );
        },
      );
    });

    describe("a job that must not send", () => {
      const unsent = async (options: JobOptions = {}) => {
        const { fetch, calls } = fakeFetch(() => answer(204));
        const outcome = await deliver(fetch, options);
        expect(calls).toEqual([]);
        return outcome;
      };

      it("ends as canceled when the endpoint was disabled after the enqueue", async () => {
        await seedWebhookEndpoint({ enabled: false, disabledReason: "manual" });
        await seedWebhookEvent();
        await seedWebhookDelivery();

        expect(await unsent()).toBe("canceled");

        expect(await deliveryRow()).toMatchObject({
          status: "canceled",
          attempts: 0,
          claimToken: null,
          claimedUntil: null,
        });
        expect(await attemptsOf()).toEqual([]);
        expect(enqueuedJobs()).toEqual([]);
      });

      it.each([
        ["repeats a finished attempt", 2, 2],
        ["comes before its turn", 1, 3],
      ])("ends as stale when it %s", async (_label, attempts, attempt) => {
        await seedPendingDelivery({ attempts });
        const before = await deliveryRow();

        expect(await unsent({ attempt })).toBe("stale");

        expect(await deliveryRow()).toEqual(before);
        expect(await attemptsOf()).toEqual([]);
        expect(enqueuedJobs()).toEqual([]);
      });

      it.each(["succeeded", "failed", "canceled"])(
        "ends as stale when the delivery is %s",
        async (status) => {
          await seedPendingDelivery({ status });
          const before = await deliveryRow();

          expect(await unsent()).toBe("stale");

          expect(await deliveryRow()).toEqual(before);
        },
      );

      it.each([
        ["a minute", "2026-12-19T10:01:05.000Z"],
        ["the current millisecond", "2026-12-19T10:00:05.000Z"],
      ])(
        "ends as stale while another job holds the lease for %s",
        async (_label, claimedUntil) => {
          await seedPendingDelivery({
            claimToken: "claim-b",
            claimedUntil: new Date(claimedUntil),
          });
          const before = await deliveryRow();

          expect(await unsent()).toBe("stale");

          expect(await deliveryRow()).toEqual(before);
        },
      );

      it("ends as stale for a delivery of another organization", async () => {
        await seedPendingDelivery();
        const before = await deliveryRow();

        expect(await unsent({ organizationId: ORG_B })).toBe("stale");

        expect(await deliveryRow()).toEqual(before);
        expect(await attemptsOf()).toEqual([]);
      });

      it("ends as stale for a deleted delivery", async () => {
        await seedWebhookEndpoint();

        expect(await unsent()).toBe("stale");
      });
    });

    describe("the claim", () => {
      it("holds a lease of 60 seconds with a fresh token during the call", async () => {
        await seedPendingDelivery({
          claimToken: "claim-of-a-crashed-job",
          claimedUntil: new Date("2026-12-19T10:00:04.999Z"),
        });
        const { fetch, hasStarted, respond } = stalledFetch();
        const running = deliver(fetch);
        await hasStarted;

        expect(await deliveryRow()).toMatchObject({
          status: "pending",
          attempts: 0,
          claimToken: "claim-a",
          claimedUntil: new Date("2026-12-19T10:01:05.000Z"),
        });

        respond(answer(204));
        expect(await running).toBe("succeeded");
      });

      it("lets one of two simultaneous jobs send", async () => {
        await seedPendingDelivery();
        const { fetch, calls } = fakeFetch(async () => {
          await new Promise((resolve) => setTimeout(resolve, 50));
          return answer(204);
        });

        const outcomes = await Promise.all([
          deliver(fetch, { claimToken: "claim-a" }),
          deliver(fetch, { claimToken: "claim-b" }),
        ]);

        expect(outcomes.sort()).toEqual(["stale", "succeeded"]);
        expect(calls).toHaveLength(1);
        expect(await attemptsOf()).toHaveLength(1);
      });

      it("of a crashed job is recovered after its lease and sent", async () => {
        await seedPendingDelivery({
          claimToken: "claim-of-a-crashed-job",
          claimedUntil: new Date("2026-12-19T10:01:00.000Z"),
          nextAttemptAt: new Date("2026-12-19T09:50:00.000Z"),
        });
        vi.setSystemTime(new Date("2026-12-19T10:00:30.000Z"));
        expect(await recover()).toEqual({ requeued: 0 });
        expect(enqueuedJobs()).toEqual([]);

        vi.setSystemTime(new Date("2026-12-19T10:01:01.000Z"));
        expect(await recover()).toEqual({ requeued: 1 });
        expect(enqueuedJobs()).toMatchObject([
          {
            payload: { deliveryId: DELIVERY, attempt: 1 },
            jobKey:
              "0190a000-0000-7000-8000-00000000d001:1:recovered:1797673800000",
          },
        ]);

        const { fetch, calls } = fakeFetch(() => answer(204));
        expect(await deliver(fetch)).toBe("succeeded");
        expect(calls).toHaveLength(1);
      });

      it("taken over by a newer job discards the late result", async () => {
        await seedPendingDelivery({
          nextAttemptAt: new Date("2026-12-19T09:50:00.000Z"),
        });
        vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
        const slow = stalledFetch();
        const jobA = deliver(slow.fetch, { claimToken: "claim-a" });
        await slow.hasStarted;

        vi.setSystemTime(new Date("2026-12-19T10:01:01.000Z"));
        expect(await recover()).toEqual({ requeued: 1 });
        expect(
          await deliver(fakeFetch(() => answer(204)).fetch, {
            claimToken: "claim-b",
          }),
        ).toBe("succeeded");

        vi.setSystemTime(new Date("2026-12-19T10:01:05.000Z"));
        slow.respond(answer(500));

        expect(await jobA).toBe("stale");
        expect(await deliveryRow()).toMatchObject({
          status: "succeeded",
          attempts: 1,
          lastStatusCode: 204,
          claimToken: null,
        });
        expect(await attemptsOf()).toMatchObject([{ statusCode: 204 }]);
        expect(await endpointState()).toMatchObject({ consecutiveFailures: 0 });
        expect(enqueuedJobs().map(({ payload }) => payload)).toEqual([
          { deliveryId: DELIVERY, attempt: 1 },
        ]);
        expect(logged(CLAIM_LOST)).toEqual([
          { level: "warn", attributes: { deliveryId: DELIVERY, attempt: 1 } },
        ]);
      });

      it("held by a newer job that is still sending survives the late result", async () => {
        await seedPendingDelivery();
        vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
        const first = stalledFetch();
        const second = stalledFetch();
        const jobA = deliver(first.fetch, { claimToken: "claim-a" });
        await first.hasStarted;
        vi.setSystemTime(new Date("2026-12-19T10:01:01.000Z"));
        const jobB = deliver(second.fetch, { claimToken: "claim-b" });
        await second.hasStarted;

        first.respond(answer(500));
        expect(await jobA).toBe("stale");

        expect(await deliveryRow()).toMatchObject({
          status: "pending",
          attempts: 0,
          claimToken: "claim-b",
          claimedUntil: new Date("2026-12-19T10:02:01.000Z"),
        });
        expect(await attemptsOf()).toEqual([]);
        expect(await endpointState()).toMatchObject({ consecutiveFailures: 0 });
        expect(enqueuedJobs()).toEqual([]);

        second.respond(answer(204));
        expect(await jobB).toBe("succeeded");
        expect(await attemptsOf()).toHaveLength(1);
      });

      it("held by a newer job survives the late result also after a cancel", async () => {
        await seedPendingDelivery();
        vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
        const first = stalledFetch();
        const second = stalledFetch();
        const jobA = deliver(first.fetch, { claimToken: "claim-a" });
        await first.hasStarted;
        vi.setSystemTime(new Date("2026-12-19T10:01:01.000Z"));
        const jobB = deliver(second.fetch, { claimToken: "claim-b" });
        await second.hasStarted;
        vi.setSystemTime(new Date("2026-12-19T10:01:02.000Z"));
        await disableAsGone();

        first.respond(answer(500));
        expect(await jobA).toBe("stale");

        expect(await attemptsOf()).toEqual([]);
        expect(await deliveryRow()).toMatchObject({
          status: "canceled",
          claimToken: "claim-b",
        });

        second.respond(answer(204));
        expect(await jobB).toBe("canceled");
        expect(await attemptsOf()).toMatchObject([
          { number: 1, statusCode: 204 },
        ]);
        expect(await deliveryRow()).toMatchObject({
          status: "canceled",
          claimToken: null,
        });
      });

      it("waits for the send lock of the organization", async () => {
        await seedPendingDelivery();
        const { fetch, calls } = fakeFetch(() => answer(204));

        const { running } = await prisma.$transaction(
          async (tx) => {
            await lockForOrganization(tx, ORG_A, "webhooks.send");
            const running = deliver(fetch);
            await untilBlocked(harness, running);
            expect(calls).toEqual([]);
            return { running };
          },
          { timeout: 15_000 },
        );

        expect(await running).toBe("succeeded");
        expect(calls).toHaveLength(1);
      });

      it("is left alone when the job was aborted before the answer", async () => {
        await seedPendingDelivery();
        const controller = new AbortController();
        const slow = stalledFetch();
        const running = deliver(slow.fetch, { signal: controller.signal });
        await slow.hasStarted;

        controller.abort(new Error("webhooks.deliver timed out"));
        slow.respond(answer(500));

        expect(await running).toBe("stale");
        expect(await deliveryRow()).toMatchObject({
          status: "pending",
          attempts: 0,
          claimToken: "claim-a",
          claimedUntil: new Date("2026-12-19T10:01:05.000Z"),
        });
        expect(await attemptsOf()).toEqual([]);
        expect(await endpointState()).toMatchObject({ consecutiveFailures: 0 });
        expect(enqueuedJobs()).toEqual([]);
      });

      it.each([
        [204, { number: 3, statusCode: 204, error: null }],
        [500, { number: 3, statusCode: 500, error: "http-status" }],
      ])(
        "canceled during the call keeps only the log of the %i",
        async (status, attempt) => {
          await seedWebhookEndpoint({
            consecutiveFailures: 7,
            lastSuccessAt: new Date("2026-12-18T12:00:00.000Z"),
          });
          await seedWebhookEvent();
          await seedWebhookDelivery({ attempts: 2, lastStatusCode: 500 });
          vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
          const slow = stalledFetch();
          const running = deliver(slow.fetch, { attempt: 3 });
          await slow.hasStarted;

          vi.setSystemTime(new Date("2026-12-19T10:00:10.000Z"));
          await disableAsGone();
          expect(await deliveryRow()).toMatchObject({
            status: "canceled",
            claimToken: "claim-a",
            claimedUntil: new Date("2026-12-19T10:01:00.000Z"),
          });

          vi.setSystemTime(new Date("2026-12-19T10:00:12.000Z"));
          slow.respond(answer(status));

          expect(await running).toBe("canceled");
          expect(await deliveryRow()).toMatchObject({
            status: "canceled",
            attempts: 2,
            lastStatusCode: 500,
            lastError: null,
            nextAttemptAt: new Date("2026-12-19T10:00:00.000Z"),
            claimToken: null,
            claimedUntil: null,
          });
          expect(await attemptsOf()).toHaveLength(1);
          expect((await attemptsOf())[0]).toMatchObject(attempt);
          expect(await endpointState()).toMatchObject({
            enabled: false,
            consecutiveFailures: 7,
            lastSuccessAt: new Date("2026-12-18T12:00:00.000Z"),
          });
          expect(enqueuedJobs()).toEqual([]);
          expect(autoDisableAudits()).toHaveLength(1);
        },
      );
    });

    describe("the cap of concurrent sends", () => {
      const send = async () => {
        const { fetch, calls } = fakeFetch(() => answer(204));
        const outcome = await deliver(fetch);
        return { outcome, sent: calls.length };
      };

      it.each([
        ["25 seconds more", "2026-12-19T10:00:30.000Z"],
        ["the current millisecond", "2026-12-19T10:00:05.000Z"],
      ])(
        "defers a sixth send while five leases last for %s",
        async (_label, claimedUntil) => {
          await seedPendingDelivery();
          await seedLeases(claimedUntil, 5);

          expect(await send()).toEqual({ outcome: "deferred", sent: 0 });

          expect(await deliveryRow()).toMatchObject({
            status: "pending",
            attempts: 0,
            claimToken: null,
            claimedUntil: null,
            nextAttemptAt: new Date("2026-12-19T10:00:10.000Z"),
          });
          expect(await attemptsOf()).toEqual([]);
          expect(await endpointState()).toMatchObject({
            consecutiveFailures: 0,
          });
          expect(enqueuedJobs()).toEqual([
            {
              organizationId: ORG_A,
              name: "webhooks.deliver",
              payload: { deliveryId: DELIVERY, attempt: 1 },
              jobKey:
                "0190a000-0000-7000-8000-00000000d001:1:deferred:1797674410000",
              delayMs: 5000,
              inTransaction: true,
            },
          ]);
        },
      );

      it("changes nothing when the deferred attempt can't be enqueued", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 5);
        const before = await deliveryRow();
        queueProbe.failure = new Error("queue down");

        await expect(send()).rejects.toThrow("queue down");

        expect(await deliveryRow()).toEqual(before);
      });

      it.each([
        [1, 5000],
        [5, 5000],
        [6, 10_000],
        [40, 40_000],
        [295, 295_000],
        [300, 300_000],
        [301, 300_000],
        [1000, 300_000],
      ])(
        "with %i waiting deliveries defers for %i ms",
        async (waiting, delayMs) => {
          await seedPendingDelivery();
          await seedLeases("2026-12-19T10:00:30.000Z", 5);
          await seedWaiting(waiting - 1);

          expect(await send()).toEqual({ outcome: "deferred", sent: 0 });

          expect(enqueuedJobs()).toMatchObject([{ delayMs }]);
        },
      );

      it("moves the next attempt and names the job by the grown delay", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 5);
        await seedWaiting(5);

        await send();

        expect(await deliveryRow()).toMatchObject({
          nextAttemptAt: new Date("2026-12-19T10:00:15.000Z"),
        });
        expect(enqueuedJobs()).toMatchObject([
          {
            jobKey:
              "0190a000-0000-7000-8000-00000000d001:1:deferred:1797674415000",
            delayMs: 10_000,
          },
        ]);
      });

      it.each([
        ["shortest", 1, 0, 4500],
        ["longest", 1, 1, 5500],
        ["longest possible", 1000, 1, 330_000],
      ])(
        "spreads the deferral by 10 percent: the %s",
        async (_label, waiting, drawn, delayMs) => {
          await seedPendingDelivery();
          await seedLeases("2026-12-19T10:00:30.000Z", 5);
          await seedWaiting(waiting - 1);
          const { fetch } = fakeFetch(() => answer(204));

          expect(await deliver(fetch, { random: () => drawn })).toBe(
            "deferred",
          );

          expect(enqueuedJobs()).toMatchObject([{ delayMs }]);
        },
      );

      it.each<[string, number, Parameters<typeof seedWaiting>[1]]>([
        [
          "due in exactly 5 minutes",
          10_000,
          { nextAttemptAt: new Date("2026-12-19T10:05:05.000Z") },
        ],
        [
          "due later than in 5 minutes",
          5000,
          { nextAttemptAt: new Date("2026-12-19T10:05:05.001Z") },
        ],
        [
          "with an expired lease",
          10_000,
          { claimedUntil: new Date("2026-12-19T10:00:04.999Z") },
        ],
        [
          "with a lease that ends now",
          5000,
          { claimedUntil: new Date("2026-12-19T10:00:05.000Z") },
        ],
        ["that is canceled", 5000, { status: "canceled" }],
        ["that failed", 5000, { status: "failed" }],
        ["that succeeded", 5000, { status: "succeeded" }],
        [
          "of another organization",
          5000,
          { organizationId: ORG_B, endpointId: ENDPOINT_C },
        ],
      ])(
        "next to five waiting deliveries a sixth %s gives %i ms",
        async (_label, delayMs, sixth) => {
          await seedPendingDelivery();
          await seedWebhookEndpoint({ id: ENDPOINT_C, organizationId: ORG_B });
          await seedLeases("2026-12-19T10:00:30.000Z", 5);
          await seedWaiting(4);
          await seedWaiting(1, sixth);

          expect(await send()).toEqual({ outcome: "deferred", sent: 0 });

          expect(enqueuedJobs()).toMatchObject([{ delayMs }]);
        },
      );

      it("reads at most 300 waiting deliveries of a backlog of 1000", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 5);
        await seedWaiting(999);

        expect(await send()).toEqual({ outcome: "deferred", sent: 0 });

        expect(harness.mostDeliveriesRead()).toBe(300);
      });

      const sendBehindTheLock = async () => {
        const { fetch, calls } = fakeFetch(() => answer(204));
        const { running, endedBehindTheLock } = await prisma.$transaction(
          async (tx) => {
            await lockForOrganization(tx, ORG_A, "webhooks.send");
            let hasEnded = false;
            const running = deliver(fetch).finally(() => {
              hasEnded = true;
            });
            await untilBlocked(harness, running);
            return { running, endedBehindTheLock: hasEnded };
          },
          { timeout: 15_000 },
        );
        return {
          outcome: await running,
          endedBehindTheLock,
          sent: calls.length,
        };
      };

      it("defers a sixth send without waiting for the send lock of the organization", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 5);

        expect(await sendBehindTheLock()).toEqual({
          outcome: "deferred",
          endedBehindTheLock: true,
          sent: 0,
        });

        expect(await deliveryRow()).toMatchObject({
          status: "pending",
          attempts: 0,
          claimToken: null,
          nextAttemptAt: new Date("2026-12-19T10:00:10.000Z"),
        });
        expect(enqueuedJobs()).toMatchObject([
          {
            name: "webhooks.deliver",
            payload: { deliveryId: DELIVERY, attempt: 1 },
            delayMs: 5000,
            inTransaction: true,
          },
        ]);
      });

      it("takes the send lock for a fifth send", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 4);

        expect(await sendBehindTheLock()).toEqual({
          outcome: "succeeded",
          endedBehindTheLock: false,
          sent: 1,
        });
      });

      it("cancels the delivery of a disabled endpoint while five leases are live", async () => {
        await seedWebhookEndpoint({ enabled: false, disabledReason: "manual" });
        await seedWebhookEvent();
        await seedWebhookDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 5);

        expect(await send()).toEqual({ outcome: "canceled", sent: 0 });

        expect(await deliveryRow()).toMatchObject({
          status: "canceled",
          attempts: 0,
          claimToken: null,
        });
        expect(enqueuedJobs()).toEqual([]);
      });

      it("fails a delivery above the payload limit while five leases are live", async () => {
        await seedWebhookEndpoint();
        await seedWebhookEvent({ data: undefined, dataBytes: 60_011 });
        await seedWebhookDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 5);

        expect(await send()).toEqual({ outcome: "failed", sent: 0 });

        expect(await deliveryRow()).toMatchObject({
          status: "failed",
          attempts: 1,
          lastError: "payload-too-large",
        });
        expect(enqueuedJobs()).toEqual([]);
      });

      it.each<[string, Parameters<typeof seedPendingDelivery>[0], JobOptions]>([
        ["with a repeated attempt number", { attempts: 2 }, { attempt: 2 }],
        ["with an attempt number ahead", { attempts: 1 }, { attempt: 3 }],
        ["that was canceled", { status: "canceled" }, {}],
        [
          "that another job is sending",
          {
            claimToken: "claim-b",
            claimedUntil: new Date("2026-12-19T10:00:30.000Z"),
          },
          {},
        ],
        ["of another organization", {}, { organizationId: ORG_B }],
      ])(
        "ends a delivery %s as stale while five leases are live",
        async (_label, delivery, options) => {
          await seedPendingDelivery(delivery);
          await seedLeases(
            "2026-12-19T10:00:30.000Z",
            5,
            options.organizationId ?? ORG_A,
          );
          const before = await deliveryRow();
          const { fetch, calls } = fakeFetch(() => answer(204));

          expect(await deliver(fetch, options)).toBe("stale");

          expect(calls).toEqual([]);
          expect(await deliveryRow()).toEqual(before);
          expect(enqueuedJobs()).toEqual([]);
        },
      );

      it("lets a fifth send through", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 4);

        expect(await send()).toEqual({ outcome: "succeeded", sent: 1 });
      });

      it("ignores expired leases", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:04.999Z", 5);

        expect(await send()).toEqual({ outcome: "succeeded", sent: 1 });
      });

      it("ignores the leases of another organization", async () => {
        await seedPendingDelivery();
        await seedLeases("2026-12-19T10:00:30.000Z", 5, ORG_B);

        expect(await send()).toEqual({ outcome: "succeeded", sent: 1 });
      });

      it("does not defer an attempt that is already stale", async () => {
        await seedPendingDelivery({ status: "succeeded" });
        await seedLeases("2026-12-19T10:00:30.000Z", 5);

        expect(await send()).toEqual({ outcome: "stale", sent: 0 });
        expect(enqueuedJobs()).toEqual([]);
      });

      it("holds when eight deliveries start together", async () => {
        await seedPendingDelivery();
        const ids = [DELIVERY, OTHER_DELIVERY, ...LEASES];
        ids.push("0190a000-0000-7000-8000-00000000c006");
        for (const [index, id] of ids.slice(1).entries()) {
          await seedWebhookDelivery({ id, sequence: index + 1 });
        }
        let ended = 0;
        const { fetch, calls } = fakeFetch(async () => {
          await vi.waitFor(() => expect(ended).toBeGreaterThanOrEqual(3), {
            timeout: 5000,
            interval: 10,
          });
          return answer(204);
        });

        const outcomes = await Promise.all(
          ids.map(async (deliveryId) => {
            const outcome = await deliver(fetch, {
              deliveryId,
              claimToken: `claim-${deliveryId}`,
            });
            ended += 1;
            return outcome;
          }),
        );

        expect(calls).toHaveLength(5);
        expect(outcomes.sort()).toEqual([
          "deferred",
          "deferred",
          "deferred",
          "succeeded",
          "succeeded",
          "succeeded",
          "succeeded",
          "succeeded",
        ]);
      });
    });

    describe("what is kept of an answer", () => {
      it.each([
        [
          "a NUL and half of a surrogate pair",
          `ok${NUL}${LONE_SURROGATE}`,
          `ok${REPLACEMENT}`,
        ],
        ["a whole surrogate pair", "ok \ud83d\ude00", "ok \ud83d\ude00"],
      ])("%s", async (_label, bodySnippet, responseSnippet) => {
        await seedPendingDelivery();

        await deliver(fakeFetch(() => answer(500, { bodySnippet })).fetch);

        expect(await attemptsOf()).toMatchObject([{ responseSnippet }]);
      });

      it.each([
        [
          "with padding",
          "got v1,MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSwAAAAAAAAAAA= end",
        ],
        ["without padding", "got v1,MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw end"],
      ])("no signature that is echoed %s", async (_label, bodySnippet) => {
        await seedPendingDelivery();

        await deliver(fakeFetch(() => answer(500, { bodySnippet })).fetch);

        expect(
          (await attemptsOf()).map(({ responseSnippet }) => responseSnippet),
        ).toEqual(["got v1,[removed] end"]);
      });

      it.each([
        ["a plain error", new Error(`socket hang up ${DEAD_ADDRESS}`)],
        [
          "the cause of a SafeFetchError",
          new SafeFetchError("connect", new Error(`refused ${DEAD_ADDRESS}`)),
        ],
      ])("never the address in %s", async (_label, error) => {
        await seedPendingDelivery();
        const { fetch } = fakeFetch(() => {
          throw error;
        });

        expect(await deliver(fetch)).toBe("retry-scheduled");

        expect(await attemptsOf()).toMatchObject([
          { number: 1, statusCode: null, error: "connect" },
        ]);
        const kept = JSON.stringify([
          logs.records,
          await deliveryRow(),
          await attemptsOf(),
          await endpointState(),
          enqueuedJobs(),
        ]);
        expect(kept).not.toContain(DEAD_ADDRESS);
      });

      it("never the signing secret", async () => {
        await seedPendingDelivery();
        await seedWebhookDelivery({ id: OTHER_DELIVERY, sequence: 1 });

        const answers: SafeFetchResult[] = [answer(500), answer(410)];
        const { fetch } = fakeFetch(() => answers.shift() ?? answer(204));
        await deliver(fetch);
        await deliver(fetch, { deliveryId: OTHER_DELIVERY });

        const kept = JSON.stringify([
          logs.records,
          webhooksProbe.audits,
          deliveredEvents(),
          mail.sent,
          enqueuedJobs(),
          await deliveryRow(),
          await attemptsOf(),
          await endpointState(),
        ]);
        expect(autoDisableAudits()).toHaveLength(1);
        expect(kept).not.toContain("whsec_");
        expect(kept).not.toContain("MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw");
      });
    });

    describe("a test message", () => {
      it("carries its own id, also when it is sent again", async () => {
        await seedWebhookEndpoint();
        await seedWebhookDelivery({ eventId: null });
        const answers = [answer(500), answer(204)];
        const { fetch, calls } = fakeFetch(
          () => answers.shift() ?? answer(204),
        );

        expect(await deliver(fetch)).toBe("retry-scheduled");
        expect(await deliver(fetch, { attempt: 2 })).toBe("succeeded");

        const bodies = calls.map(
          ({ init }) => JSON.parse(init.body) as Record<string, unknown>,
        );
        expect(bodies[0]).toMatchObject({
          type: "webhooks.test",
          organizationId: ORG_A,
          data: { message: "Test message" },
        });
        expect(bodies[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(bodies[0]?.id).not.toBe(EVENT_ID);
        expect(calls.map(({ init }) => init.headers["webhook-id"])).toEqual([
          bodies[0]?.id,
          bodies[0]?.id,
        ]);
        expect(bodies[1]).toEqual(bodies[0]);
      });
    });
  });
}
