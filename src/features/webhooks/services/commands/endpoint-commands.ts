"use server";

import { env } from "@/env";
import { gatoConfig } from "@/server-registry.generated";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { codedError } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { outboundPolicy } from "@/shared/lib/outbound";
import { prisma } from "@/shared/lib/prisma";
import { createWebhookSecret } from "@/shared/lib/signing";
import type { OperationResult } from "@/shared/types/common";
import {
  createEndpointSchema,
  endpointIdSchema,
  invalidEndpointCode,
  setEndpointEnabledSchema,
  updateEndpointSchema,
} from "../../contracts/webhook.schemas";
import { sealSecret } from "../endpoint-secret";

const MODULE_KEY = "webhooks";
const MANAGE = "webhooks.manage";
const ENDPOINT_LIMIT = 10;
const PREVIOUS_SECRET_VALID_MS = 24 * 60 * 60 * 1000;
const ENTITY_TYPE = "webhook_endpoint";

const policy = outboundPolicy(gatoConfig, env.TARGET_ENV);

interface EndpointContent {
  url: string;
  description: string;
  events: string[];
}

async function findOrganizationEndpoint(id: string, organizationId: string) {
  const endpoint = await prisma.webhookEndpoint.findFirst({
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

function hasSameEvents(left: string[], right: string[]): boolean {
  return (
    left.length === right.length && left.every((name) => right.includes(name))
  );
}

function changedFields(
  current: EndpointContent,
  next: Partial<EndpointContent>,
): (keyof EndpointContent)[] {
  const isChanged = {
    url: next.url !== undefined && next.url !== current.url,
    description:
      next.description !== undefined &&
      next.description !== current.description,
    events:
      next.events !== undefined && !hasSameEvents(next.events, current.events),
  };
  return (["url", "description", "events"] as const).filter(
    (field) => isChanged[field],
  );
}

function updateAuditData(
  current: EndpointContent,
  next: Partial<EndpointContent>,
  changed: (keyof EndpointContent)[],
) {
  if (next.url === undefined || next.url === current.url) {
    return { newData: { changed } };
  }
  return {
    oldData: { host: hostOf(current.url) },
    newData: { changed, host: hostOf(next.url) },
  };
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
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}))`;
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
    const current = await findOrganizationEndpoint(id, organizationId);
    const changed = changedFields(current, content);
    if (changed.length === 0) {
      return { success: true };
    }
    await prisma.$transaction(async (tx) => {
      const updated = await tx.webhookEndpoint.updateMany({
        where: { id, organizationId },
        data: content,
      });
      if (updated.count === 0) {
        throw codedError("webhooks.endpoint-not-found");
      }
      await emit(
        "webhooks.endpoint-updated",
        { endpointId: id, changed },
        { tx },
      );
    });
    await trackAudit({
      ...auditActor(context),
      action: "webhook.endpoint_updated",
      entityType: ENTITY_TYPE,
      entityId: id,
      ...updateAuditData(current, content, changed),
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
    await findOrganizationEndpoint(id, organizationId);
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
          : {
              enabled: false,
              disabledReason: "manual",
              disabledAt: new Date(),
            },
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
    if (count > 0) {
      await trackAudit({
        ...auditActor(context),
        action: enabled
          ? "webhook.endpoint_enabled"
          : "webhook.endpoint_disabled",
        entityType: ENTITY_TYPE,
        entityId: id,
      });
    }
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
    const current = await findOrganizationEndpoint(id, organizationId);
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
      await findOrganizationEndpoint(id, organizationId);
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
    const endpoint = await findOrganizationEndpoint(id, organizationId);
    await prisma.$transaction(async (tx) => {
      const deleted = await tx.webhookEndpoint.deleteMany({
        where: { id, organizationId },
      });
      if (deleted.count === 0) {
        throw codedError("webhooks.endpoint-not-found");
      }
      await emit("webhooks.endpoint-deleted", { endpointId: id }, { tx });
    });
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
