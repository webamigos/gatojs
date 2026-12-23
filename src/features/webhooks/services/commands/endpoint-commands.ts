"use server";

import { env } from "@/env";
import { gatoConfig } from "@/server-registry.generated";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { codedError } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { deleteInBatches } from "@/shared/lib/delete-in-batches";
import { outboundPolicy } from "@/shared/lib/outbound";
import { prisma } from "@/shared/lib/prisma";
import { createWebhookSecret } from "@/shared/lib/signing";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { hasSameEvents } from "../../contracts/same-events";
import {
  createEndpointSchema,
  endpointIdSchema,
  invalidEndpointCode,
  setEndpointEnabledSchema,
  updateEndpointSchema,
} from "../../contracts/webhook.schemas";
import { lockEndpoint } from "../endpoint-health";
import { sealSecret } from "../endpoint-secret";
import type { WebhookTransaction } from "../transaction";

const MODULE_KEY = "webhooks";
const MANAGE = "webhooks.manage";
const ENDPOINT_LIMIT = 10;
const CREATE_LOCK = "webhooks.create-endpoint";
// WHY: a delete can wait for a result or another delete that holds the endpoint's lock, longer
// than the default 5 s.
const DELETE_TIMEOUT_MS = 60_000;
const DELETE_BATCH_SIZE = 5000;
const PREVIOUS_SECRET_VALID_MS = 24 * 60 * 60 * 1000;
const ENTITY_TYPE = "webhook_endpoint";
const CONTENT_FIELDS = ["url", "description", "events"] as const;

const policy = outboundPolicy(gatoConfig, env.TARGET_ENV);

interface EndpointContent {
  url: string;
  description: string;
  events: string[];
}

async function findOrganizationEndpoint(
  db: Pick<WebhookTransaction, "webhookEndpoint">,
  id: string,
  organizationId: string,
) {
  const endpoint = await db.webhookEndpoint.findFirst({
    where: { id, organizationId },
    select: {
      url: true,
      description: true,
      events: true,
      secretCiphertext: true,
    },
  });
  if (endpoint === null) {
    throw codedError("webhooks.endpoint-not-found");
  }
  return endpoint;
}

function hostOf(url: string): string {
  return new URL(url).host;
}

function hostAndEvents({ url, events }: { url: string; events: string[] }) {
  return { host: hostOf(url), events };
}

function changesTo(
  current: EndpointContent,
  next: Partial<EndpointContent>,
): Partial<EndpointContent> {
  const repeatsEvents =
    next.events !== undefined && hasSameEvents(next.events, current.events);
  return {
    url: next.url === current.url ? undefined : next.url,
    description:
      next.description === current.description ? undefined : next.description,
    events: repeatsEvents ? undefined : next.events,
  };
}

function updateAuditData(
  current: EndpointContent,
  changes: Partial<EndpointContent>,
  changed: (keyof EndpointContent)[],
) {
  const { url, events } = changes;
  if (url === undefined && events === undefined) {
    return { newData: { changed } };
  }
  return {
    oldData: {
      ...(url !== undefined && { host: hostOf(current.url) }),
      ...(events !== undefined && { events: current.events }),
    },
    newData: {
      changed,
      ...(url !== undefined && { host: hostOf(url) }),
      ...(events !== undefined && { events }),
    },
  };
}

function disabledByHand() {
  return { enabled: false, disabledReason: "manual", disabledAt: new Date() };
}

async function stopNewDeliveries(
  id: string,
  organizationId: string,
): Promise<void> {
  await prisma.$transaction(
    async (tx) => {
      await lockEndpoint(tx, { endpointId: id, organizationId });
      await tx.webhookEndpoint.updateMany({
        where: { id, organizationId, enabled: true },
        data: disabledByHand(),
      });
    },
    { timeout: DELETE_TIMEOUT_MS },
  );
}

async function deleteLog(
  endpointId: string,
  organizationId: string,
): Promise<void> {
  const where = { organizationId, endpointId };
  const deleteBatch = (limit: number) =>
    prisma.$transaction(
      async (tx) => {
        await lockEndpoint(tx, { endpointId, organizationId });
        return tx.webhookDelivery.deleteMany({ where, limit });
      },
      { timeout: DELETE_TIMEOUT_MS },
    );
  let left: { id: string } | null;
  // WHY: the prune can take rows of a batch first, so a short batch does not mean an empty log.
  do {
    await deleteInBatches(deleteBatch, {
      batchSize: DELETE_BATCH_SIZE,
      shouldContinue: () => true,
    });
    left = await prisma.webhookDelivery.findFirst({
      where,
      select: { id: true },
    });
  } while (left !== null);
}

const createEndpoint = defineCommand({
  key: "webhooks.create-endpoint",
  blockedWhenImpersonating: true,
  module: MODULE_KEY,
  access: "module",
  permission: MANAGE,
  input: createEndpointSchema(policy),
  failureCode: "webhooks.failed",
  deniedCode: "core.denied",
  invalidInputCode: invalidEndpointCode,
  events: ["webhooks.endpoint-created"],
  run: async (
    { url, description, events },
    context,
    emit,
  ): Promise<OperationResult<{ id: string; secret: string }>> => {
    const { organizationId } = context;
    const secret = createWebhookSecret();
    const secretCiphertext = await sealSecret(organizationId, secret);
    const summary = hostAndEvents({ url, events });
    const { id } = await prisma.$transaction(async (tx) => {
      await lockForOrganization(tx, organizationId, CREATE_LOCK);
      const endpoints = await tx.webhookEndpoint.count({
        where: { organizationId },
      });
      if (endpoints >= ENDPOINT_LIMIT) {
        throw codedError("webhooks.limit-reached");
      }
      const endpoint = await tx.webhookEndpoint.create({
        data: {
          organizationId,
          createdById: context.userId,
          url,
          description,
          events,
          secretCiphertext,
        },
        select: { id: true },
      });
      await emit(
        "webhooks.endpoint-created",
        { endpointId: endpoint.id, ...summary },
        { tx },
      );
      return endpoint;
    });
    await trackAudit({
      ...auditActor(context),
      action: "webhook.endpoint_created",
      entityType: ENTITY_TYPE,
      entityId: id,
      newData: summary,
    });
    return { success: true, data: { id, secret } };
  },
});

const updateEndpoint = defineCommand({
  key: "webhooks.update-endpoint",
  module: MODULE_KEY,
  access: "module",
  permission: MANAGE,
  input: updateEndpointSchema(policy),
  failureCode: "webhooks.failed",
  deniedCode: "core.denied",
  invalidInputCode: invalidEndpointCode,
  events: ["webhooks.endpoint-updated"],
  run: async ({ id, ...content }, context, emit): Promise<OperationResult> => {
    const { organizationId } = context;
    const auditData = await prisma.$transaction(async (tx) => {
      await lockEndpoint(tx, { endpointId: id, organizationId });
      const current = await findOrganizationEndpoint(tx, id, organizationId);
      const changes = changesTo(current, content);
      const changed = CONTENT_FIELDS.filter(
        (field) => changes[field] !== undefined,
      );
      if (changed.length === 0) {
        return null;
      }
      if (changes.url !== undefined && context.impersonatedBy !== null) {
        throw codedError("core.impersonation-blocked");
      }
      const updated = await tx.webhookEndpoint.updateMany({
        where: { id, organizationId },
        data: changes,
      });
      if (updated.count === 0) {
        throw codedError("webhooks.endpoint-not-found");
      }
      await emit(
        "webhooks.endpoint-updated",
        { endpointId: id, changed },
        { tx },
      );
      return updateAuditData(current, changes, changed);
    });
    if (auditData === null) {
      return { success: true };
    }
    await trackAudit({
      ...auditActor(context),
      action: "webhook.endpoint_updated",
      entityType: ENTITY_TYPE,
      entityId: id,
      ...auditData,
    });
    return { success: true };
  },
});

const setEndpointEnabled = defineCommand({
  key: "webhooks.set-endpoint-enabled",
  module: MODULE_KEY,
  access: "module",
  permission: MANAGE,
  input: setEndpointEnabledSchema,
  failureCode: "webhooks.failed",
  deniedCode: "core.denied",
  invalidInputCode: invalidEndpointCode,
  events: ["webhooks.endpoint-enabled", "webhooks.endpoint-disabled"],
  run: async ({ id, enabled }, context, emit): Promise<OperationResult> => {
    const { organizationId } = context;
    const count = await prisma.$transaction(async (tx) => {
      const switched = await tx.webhookEndpoint.updateMany({
        where: { id, organizationId, enabled: !enabled },
        data: enabled
          ? {
              enabled: true,
              disabledReason: null,
              disabledAt: null,
              consecutiveFailures: 0,
              firstFailureAt: null,
            }
          : disabledByHand(),
      });
      if (switched.count > 0 && enabled) {
        await emit("webhooks.endpoint-enabled", { endpointId: id }, { tx });
      }
      if (switched.count > 0 && !enabled) {
        await emit(
          "webhooks.endpoint-disabled",
          { endpointId: id, reason: "manual" },
          { tx },
        );
      }
      return switched.count;
    });
    if (count === 0) {
      await findOrganizationEndpoint(prisma, id, organizationId);
      return { success: true };
    }
    await trackAudit({
      ...auditActor(context),
      action: enabled
        ? "webhook.endpoint_enabled"
        : "webhook.endpoint_disabled",
      entityType: ENTITY_TYPE,
      entityId: id,
    });
    return { success: true };
  },
});

const rotateSecret = defineCommand({
  key: "webhooks.rotate-secret",
  blockedWhenImpersonating: true,
  module: MODULE_KEY,
  access: "module",
  permission: MANAGE,
  input: endpointIdSchema,
  failureCode: "webhooks.failed",
  deniedCode: "core.denied",
  invalidInputCode: invalidEndpointCode,
  events: ["webhooks.secret-rotated"],
  run: async (
    { id },
    context,
    emit,
  ): Promise<OperationResult<{ secret: string }>> => {
    const { organizationId } = context;
    const current = await findOrganizationEndpoint(prisma, id, organizationId);
    const secret = createWebhookSecret();
    const secretCiphertext = await sealSecret(organizationId, secret);
    const now = new Date();
    const count = await prisma.$transaction(async (tx) => {
      const rotated = await tx.webhookEndpoint.updateMany({
        where: {
          id,
          organizationId,
          OR: [
            { previousSecretExpiresAt: null },
            { previousSecretExpiresAt: { lte: now } },
          ],
        },
        data: {
          secretCiphertext,
          previousSecretCiphertext: current.secretCiphertext,
          previousSecretExpiresAt: new Date(
            now.getTime() + PREVIOUS_SECRET_VALID_MS,
          ),
        },
      });
      if (rotated.count > 0) {
        await emit("webhooks.secret-rotated", { endpointId: id }, { tx });
      }
      return rotated.count;
    });
    if (count === 0) {
      await findOrganizationEndpoint(prisma, id, organizationId);
      throw codedError("webhooks.rotation-pending");
    }
    await trackAudit({
      ...auditActor(context),
      action: "webhook.secret_rotated",
      entityType: ENTITY_TYPE,
      entityId: id,
    });
    return { success: true, data: { secret } };
  },
});

const deleteEndpoint = defineCommand({
  key: "webhooks.delete-endpoint",
  module: MODULE_KEY,
  access: "module",
  permission: MANAGE,
  input: endpointIdSchema,
  failureCode: "webhooks.failed",
  deniedCode: "core.denied",
  invalidInputCode: invalidEndpointCode,
  events: ["webhooks.endpoint-deleted"],
  run: async ({ id }, context, emit): Promise<OperationResult> => {
    const { organizationId } = context;
    const endpoint = await findOrganizationEndpoint(prisma, id, organizationId);
    await stopNewDeliveries(id, organizationId);
    await deleteLog(id, organizationId);
    await prisma.$transaction(
      async (tx) => {
        await lockEndpoint(tx, { endpointId: id, organizationId });
        const deleted = await tx.webhookEndpoint.deleteMany({
          where: { id, organizationId },
        });
        if (deleted.count === 0) {
          throw codedError("webhooks.endpoint-not-found");
        }
        await emit("webhooks.endpoint-deleted", { endpointId: id }, { tx });
      },
      { timeout: DELETE_TIMEOUT_MS },
    );
    await trackAudit({
      ...auditActor(context),
      action: "webhook.endpoint_deleted",
      entityType: ENTITY_TYPE,
      entityId: id,
      oldData: hostAndEvents(endpoint),
    });
    return { success: true };
  },
});

export async function createWebhookEndpoint(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string; secret: string }>> {
  return runCommand(createEndpoint, input, confirmation);
}

export async function updateWebhookEndpoint(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(updateEndpoint, input, confirmation);
}

export async function setWebhookEndpointEnabled(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(setEndpointEnabled, input, confirmation);
}

export async function rotateWebhookSecret(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ secret: string }>> {
  return runCommand(rotateSecret, input, confirmation);
}

export async function deleteWebhookEndpoint(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(deleteEndpoint, input, confirmation);
}
