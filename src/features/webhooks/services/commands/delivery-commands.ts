"use server";

import { auditActor, trackAudit } from "@/shared/lib/audit";
import { codedError } from "@/shared/lib/commands/command-errors";
import {
  defineCommand,
  type CommandContext,
} from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { jobOrigin } from "@/shared/lib/jobs";
import { enqueueJob } from "@/shared/lib/jobs/enqueue-job";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import {
  deliveryIdSchema,
  endpointIdSchema,
  invalidEndpointCode,
} from "../../contracts/webhook.schemas";
import { enqueueAttempt, MANUAL_DELIVERY_LOCK } from "../delivery-job";
import type { WebhookTransaction } from "../transaction";

const MODULE_KEY = "webhooks";
const MANAGE = "webhooks.manage";
const ENTITY_TYPE = "webhook_endpoint";
const MANUAL_LIMIT = 10;
const MANUAL_WINDOW_MS = 60_000;

interface NewDelivery {
  endpointId: string;
  eventId: string | null;
  sequence?: number;
}

async function assertEndpointEnabled(
  tx: WebhookTransaction,
  id: string,
  organizationId: string,
): Promise<void> {
  const endpoint = await tx.webhookEndpoint.findFirst({
    where: { id, organizationId },
    select: { enabled: true },
  });
  if (endpoint === null) {
    throw codedError("webhooks.endpoint-not-found");
  }
  if (!endpoint.enabled) {
    throw codedError("webhooks.endpoint-disabled");
  }
}

async function findRepeatableDelivery(
  tx: WebhookTransaction,
  id: string,
  organizationId: string,
): Promise<{ endpointId: string; eventId: string }> {
  const delivery = await tx.webhookDelivery.findFirst({
    where: { id, organizationId },
    select: { endpointId: true, eventId: true },
  });
  if (delivery === null || delivery.eventId === null) {
    throw codedError("webhooks.delivery-not-found");
  }
  return { endpointId: delivery.endpointId, eventId: delivery.eventId };
}

async function nextSequence(
  tx: WebhookTransaction,
  organizationId: string,
  { endpointId, eventId }: { endpointId: string; eventId: string },
): Promise<number> {
  const { _max } = await tx.webhookDelivery.aggregate({
    where: { organizationId, endpointId, eventId },
    _max: { sequence: true },
  });
  return (_max.sequence ?? 0) + 1;
}

async function assertBelowManualLimit(
  tx: WebhookTransaction,
  organizationId: string,
): Promise<void> {
  const windowStart = new Date(Date.now() - MANUAL_WINDOW_MS);
  const recent = await tx.webhookDelivery.count({
    where: {
      organizationId,
      createdById: { not: null },
      createdAt: { gt: windowStart },
    },
  });
  if (recent >= MANUAL_LIMIT) {
    throw codedError("webhooks.too-many-manual-deliveries");
  }
}

async function addDelivery(
  tx: WebhookTransaction,
  context: CommandContext,
  delivery: NewDelivery,
): Promise<string> {
  await assertBelowManualLimit(tx, context.organizationId);
  const { id } = await tx.webhookDelivery.create({
    data: {
      ...delivery,
      organizationId: context.organizationId,
      createdById: context.userId,
      nextAttemptAt: new Date(),
    },
    select: { id: true },
  });
  const origin = jobOrigin(context);
  await enqueueAttempt(
    (name, payload, options) => enqueueJob(origin, name, payload, options),
    { deliveryId: id, attempt: 1 },
    { tx },
  );
  return id;
}

const resendDelivery = defineCommand({
  key: "webhooks.resend-delivery",
  module: MODULE_KEY,
  access: "module",
  permission: MANAGE,
  input: deliveryIdSchema,
  failureCode: "webhooks.failed",
  deniedCode: "core.denied",
  invalidInputCode: invalidEndpointCode,
  events: ["webhooks.delivery-resent"],
  run: async (
    { deliveryId: originalId },
    context,
    emit,
  ): Promise<OperationResult<{ deliveryId: string }>> => {
    const { organizationId } = context;
    const resent = await prisma.$transaction(async (tx) => {
      // WHY: two resends at once would take the same sequence number.
      await lockForOrganization(tx, organizationId, MANUAL_DELIVERY_LOCK);
      const original = await findRepeatableDelivery(
        tx,
        originalId,
        organizationId,
      );
      await assertEndpointEnabled(tx, original.endpointId, organizationId);
      const sequence = await nextSequence(tx, organizationId, original);
      const deliveryId = await addDelivery(tx, context, {
        ...original,
        sequence,
      });
      const summary = { ...original, deliveryId };
      await emit("webhooks.delivery-resent", summary, { tx });
      return summary;
    });
    const { endpointId, ...newData } = resent;
    await trackAudit({
      ...auditActor(context),
      action: "webhook.delivery_resent",
      entityType: ENTITY_TYPE,
      entityId: endpointId,
      newData,
    });
    return { success: true, data: { deliveryId: resent.deliveryId } };
  },
});

const sendTest = defineCommand({
  key: "webhooks.send-test",
  module: MODULE_KEY,
  access: "module",
  permission: MANAGE,
  input: endpointIdSchema,
  failureCode: "webhooks.failed",
  deniedCode: "core.denied",
  invalidInputCode: invalidEndpointCode,
  events: ["webhooks.test-sent"],
  run: async (
    { id: endpointId },
    context,
    emit,
  ): Promise<OperationResult<{ deliveryId: string }>> => {
    const deliveryId = await prisma.$transaction(async (tx) => {
      // WHY: tests and resends share one limit, so they are counted under one lock.
      await lockForOrganization(
        tx,
        context.organizationId,
        MANUAL_DELIVERY_LOCK,
      );
      await assertEndpointEnabled(tx, endpointId, context.organizationId);
      const id = await addDelivery(tx, context, { endpointId, eventId: null });
      await emit("webhooks.test-sent", { endpointId, deliveryId: id }, { tx });
      return id;
    });
    await trackAudit({
      ...auditActor(context),
      action: "webhook.test_sent",
      entityType: ENTITY_TYPE,
      entityId: endpointId,
      newData: { deliveryId },
    });
    return { success: true, data: { deliveryId } };
  },
});

export async function resendWebhookDelivery(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ deliveryId: string }>> {
  return runCommand(resendDelivery, input, confirmation);
}

export async function sendWebhookTest(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ deliveryId: string }>> {
  return runCommand(sendTest, input, confirmation);
}
