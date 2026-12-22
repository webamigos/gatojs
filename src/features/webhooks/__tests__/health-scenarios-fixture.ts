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
  ORG_A,
  ORG_B,
  organizationContext,
  OTHER_DELIVERY,
  resetDeliveryWorld,
  seedPendingDelivery,
  seedWebhookDelivery,
  seedWebhookEndpoint,
  type DeliveryHarness,
} from "./delivery-world-fixture";
import { deliveredEvents, webhooksProbe } from "./webhooks-registry-fixture";

function disable(organizationId = ORG_A) {
  return asOrganizationJob(organizationId, () =>
    disableEndpoint(
      ENDPOINT_A,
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
      await seedPendingDelivery({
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
      await seedPendingDelivery();

      await disable();
      await disable();

      expect(webhooksProbe.audits.map(({ action }) => action)).toEqual([
        "webhook.endpoint_auto_disabled",
      ]);
      expect(deliveredEvents()).toHaveLength(1);
      expect(mail.sent).toHaveLength(2);
    });

    it("leaves an endpoint of another organization", async () => {
      await seedPendingDelivery();
      const before = await endpointState();

      await disable(ORG_B).catch(() => undefined);

      expect(await endpointState()).toEqual(before);
      expect(await deliveryRow()).toMatchObject({ status: "pending" });
      expect(webhooksProbe.audits).toEqual([]);
      expect(deliveredEvents()).toEqual([]);
      expect(mail.sent).toEqual([]);
    });
  });
}
