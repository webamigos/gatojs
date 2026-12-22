import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { disableEndpoint } from "../services/endpoint-health";
import {
  asOrganizationJob,
  atTime,
  DELIVERY,
  deliveryRow,
  ENDPOINT_A,
  ENDPOINT_B,
  endpointState,
  enqueuedMails,
  ORG_A,
  ORG_B,
  organizationContext,
  OTHER_DELIVERY,
  resetDeliveryWorld,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  seedWebhookEvent,
  type DeliveryHarness,
} from "./delivery-world-fixture";
import { deliveredEvents, webhooksProbe } from "./webhooks-registry-fixture";

async function seedFailing(
  delivery: Parameters<typeof seedWebhookDelivery>[0] = {},
  firstFailureAt = "2026-12-13T09:00:00.000Z",
): Promise<void> {
  await seedWebhookEndpoint({
    consecutiveFailures: 20,
    firstFailureAt: new Date(firstFailureAt),
    lastSuccessAt: new Date("2026-12-01T10:00:00.000Z"),
    createdAt: new Date("2026-11-01T10:00:00.000Z"),
  });
  await seedWebhookEvent();
  await seedWebhookDelivery(delivery);
}

async function enableAgain(): Promise<void> {
  await prisma.webhookEndpoint.updateMany({
    where: { id: ENDPOINT_A, organizationId: ORG_A },
    data: { enabled: true, disabledReason: null, disabledAt: null },
  });
}

function disable(organizationId = ORG_A, endpointId = ENDPOINT_A) {
  return asOrganizationJob(organizationId, () =>
    disableEndpoint(
      endpointId,
      "failures",
      organizationContext({ organizationId }),
    ),
  );
}

export function describeEndpointHealth(harness: DeliveryHarness): void {
  describe(`disableEndpoint on ${harness.store}`, () => {
    let mail: MailCapture;

    beforeEach(async () => {
      await resetDeliveryWorld(harness);
      atTime("2026-12-19T10:00:00.000Z");
      mail = captureMail();
    });

    afterEach(() => {
      mail.restore();
      vi.useRealTimers();
    });

    afterAll(async () => {
      await prisma.$disconnect();
    });

    it("cancels the waiting deliveries of the endpoint only, and keeps their claims", async () => {
      await seedFailing({
        claimToken: "claim-a",
        claimedUntil: new Date("2026-12-19T10:01:00.000Z"),
      });
      await seedWebhookDelivery({
        id: OTHER_DELIVERY,
        sequence: 1,
        status: "succeeded",
      });
      await seedWebhookEndpoint({ id: ENDPOINT_B });
      const unrelated = "0190a000-0000-7000-8000-00000000d003";
      await seedWebhookDelivery({ id: unrelated, endpointId: ENDPOINT_B });

      await disable();

      expect(await endpointState()).toMatchObject({
        enabled: false,
        disabledReason: "failures",
        disabledAt: new Date("2026-12-19T10:00:00.000Z"),
      });
      expect(await deliveryRow(DELIVERY)).toMatchObject({
        status: "canceled",
        claimToken: "claim-a",
        claimedUntil: new Date("2026-12-19T10:01:00.000Z"),
      });
      expect(await deliveryRow(OTHER_DELIVERY)).toMatchObject({
        status: "succeeded",
      });
      expect(await deliveryRow(unrelated)).toMatchObject({ status: "pending" });
      expect(await endpointState(ENDPOINT_B)).toMatchObject({ enabled: true });
    });

    it("called twice reports the endpoint once", async () => {
      await seedFailing();

      await disable();
      await disable();

      expect(webhooksProbe.audits.map(({ action }) => action)).toEqual([
        "webhook.endpoint_auto_disabled",
      ]);
      expect(deliveredEvents()).toHaveLength(1);
      expect(mail.sent).toHaveLength(2);
    });

    it.each([
      ["2026-12-14T10:00:00.000Z", 5],
      ["2026-12-13T10:00:00.001Z", 5],
      ["2026-12-13T10:00:00.000Z", 6],
    ])(
      "mails the whole days since the first failure at %s: %i",
      async (firstFailureAt, days) => {
        await seedFailing({}, firstFailureAt);

        await disable();

        expect(mail.sent.map(({ props }) => props)).toMatchObject([
          { days },
          { days },
        ]);
      },
    );

    it("queues the mails in the transaction and keeps the time of the notice", async () => {
      await seedFailing();

      await disable();

      expect(enqueuedMails()).toEqual([
        { organizationId: ORG_A, to: "adam@a.example", inTransaction: true },
        { organizationId: ORG_A, to: "alice@a.example", inTransaction: true },
      ]);
      expect(await endpointState()).toMatchObject({
        disabledNoticeAt: new Date("2026-12-19T10:00:00.000Z"),
      });
    });

    it("mails about one endpoint once in 24 hours, and reports every time", async () => {
      await seedFailing();
      await disable();
      expect(mail.sent).toHaveLength(2);

      vi.setSystemTime(new Date("2026-12-20T09:59:00.000Z"));
      await enableAgain();
      await disable();

      expect(mail.sent).toHaveLength(2);
      expect(enqueuedMails()).toHaveLength(2);
      expect(await endpointState()).toMatchObject({
        enabled: false,
        disabledNoticeAt: new Date("2026-12-19T10:00:00.000Z"),
      });
      expect(deliveredEvents()).toHaveLength(2);
      expect(webhooksProbe.audits.map(({ action }) => action)).toEqual([
        "webhook.endpoint_auto_disabled",
        "webhook.endpoint_auto_disabled",
      ]);

      vi.setSystemTime(new Date("2026-12-20T10:00:00.000Z"));
      await enableAgain();
      await disable();

      expect(mail.sent).toHaveLength(4);
      expect(await endpointState()).toMatchObject({
        disabledNoticeAt: new Date("2026-12-20T10:00:00.000Z"),
      });
    });

    it("mails about a second endpoint of the organization at once", async () => {
      await seedFailing();
      await seedWebhookEndpoint({
        id: ENDPOINT_B,
        firstFailureAt: new Date("2026-12-13T09:00:00.000Z"),
      });

      await disable();
      expect(await endpointState(ENDPOINT_B)).toMatchObject({
        disabledNoticeAt: null,
      });
      await disable(ORG_A, ENDPOINT_B);

      expect(mail.sent).toHaveLength(4);
    });

    it("leaves an endpoint of another organization", async () => {
      await seedFailing();
      const before = await endpointState();

      await expect(disable(ORG_B)).resolves.toBeUndefined();

      expect(await endpointState()).toEqual(before);
      expect(await deliveryRow()).toMatchObject({ status: "pending" });
      expect(webhooksProbe.audits).toEqual([]);
      expect(deliveredEvents()).toEqual([]);
      expect(mail.sent).toEqual([]);
    });
  });
}
