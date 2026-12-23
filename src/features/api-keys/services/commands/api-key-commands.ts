"use server";

import { auditActor, trackAudit } from "@/shared/lib/audit";
import { codedError } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import { endOfDayInTimeZone } from "@/shared/lib/timezone";
import type { OperationResult } from "@/shared/types/common";
import {
  apiKeyIdSchema,
  createApiKeySchema,
} from "../../contracts/api-key.schemas";
import { apiKeyPepper } from "../api-key-pepper";
import { generateApiKey, hashApiKey } from "../api-key-secret";
import { isAllowedExpiryDay } from "../expiry-day";

const MODULE_KEY = "api-keys";
const CREATE_LOCK = "api-keys";
const ACTIVE_KEY_LIMIT = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

async function findOrganizationKey(id: string, organizationId: string) {
  const key = await prisma.apiKey.findFirst({
    where: { id, organizationId },
    select: { name: true, displayPrefix: true, revokedAt: true },
  });
  if (key === null) {
    throw codedError("api-keys.key-not-found");
  }
  return key;
}

function resolveExpiresAt(
  parsed: { expiresInDays?: number | null; expiresOn?: string },
  timeZone: string,
  now: Date,
): Date | null {
  if (parsed.expiresOn !== undefined) {
    return endOfDayInTimeZone(parsed.expiresOn, timeZone);
  }
  if (parsed.expiresInDays === undefined || parsed.expiresInDays === null) {
    return null;
  }
  return new Date(now.getTime() + parsed.expiresInDays * DAY_MS);
}

const createApiKey = defineCommand({
  key: "api-keys.create",
  blockedWhenImpersonating: true,
  module: MODULE_KEY,
  access: "module",
  input: createApiKeySchema(),
  failureCode: "api-keys.create-failed",
  deniedCode: "core.denied",
  events: ["api-keys.created"],
  run: async (
    parsed,
    context,
    emit,
  ): Promise<OperationResult<{ id: string; plaintext: string }>> => {
    const now = new Date();
    if (
      parsed.expiresOn !== undefined &&
      !isAllowedExpiryDay(parsed.expiresOn, context.timezone, now)
    ) {
      throw codedError("api-keys.expiry-out-of-range");
    }
    const expiresAt = resolveExpiresAt(parsed, context.timezone, now);
    const { plaintext, displayPrefix } = generateApiKey();
    const created = await prisma.$transaction(async (tx) => {
      await lockForOrganization(tx, context.organizationId, CREATE_LOCK);
      const activeKeys = await tx.apiKey.count({
        where: {
          organizationId: context.organizationId,
          revokedAt: null,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      });
      if (activeKeys >= ACTIVE_KEY_LIMIT) {
        throw codedError("api-keys.limit-reached");
      }
      const apiKey = await tx.apiKey.create({
        data: {
          organizationId: context.organizationId,
          createdById: context.userId,
          name: parsed.name,
          displayPrefix,
          hashedKey: hashApiKey(plaintext, apiKeyPepper()),
          scopes: parsed.scopes,
          expiresAt,
        },
        select: { id: true },
      });
      await emit(
        "api-keys.created",
        { apiKeyId: apiKey.id, name: parsed.name, scopes: parsed.scopes },
        { tx },
      );
      return apiKey;
    });
    await trackAudit({
      ...auditActor(context),
      action: "api_key.created",
      entityType: "api_key",
      entityId: created.id,
      newData: { name: parsed.name, scopes: parsed.scopes, displayPrefix },
    });
    return { success: true, data: { id: created.id, plaintext } };
  },
});

const revokeApiKey = defineCommand({
  key: "api-keys.revoke",
  blockedWhenImpersonating: true,
  module: MODULE_KEY,
  access: "module",
  input: apiKeyIdSchema,
  failureCode: "api-keys.revoke-failed",
  deniedCode: "core.denied",
  events: ["api-keys.revoked"],
  run: async ({ id }, context, emit): Promise<OperationResult> => {
    const key = await findOrganizationKey(id, context.organizationId);
    if (key.revokedAt !== null) {
      return { success: true };
    }
    const count = await prisma.$transaction(async (tx) => {
      const revoked = await tx.apiKey.updateMany({
        where: { id, organizationId: context.organizationId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count > 0) {
        await emit("api-keys.revoked", { apiKeyId: id }, { tx });
      }
      return revoked.count;
    });
    if (count > 0) {
      await trackAudit({
        ...auditActor(context),
        action: "api_key.revoked",
        entityType: "api_key",
        entityId: id,
        oldData: { name: key.name, displayPrefix: key.displayPrefix },
      });
    }
    return { success: true };
  },
});

const deleteApiKey = defineCommand({
  key: "api-keys.delete",
  blockedWhenImpersonating: true,
  module: MODULE_KEY,
  access: "module",
  input: apiKeyIdSchema,
  failureCode: "api-keys.delete-failed",
  deniedCode: "core.denied",
  events: ["api-keys.deleted"],
  run: async ({ id }, context, emit): Promise<OperationResult> => {
    const key = await findOrganizationKey(id, context.organizationId);
    const count = await prisma.$transaction(async (tx) => {
      const deleted = await tx.apiKey.deleteMany({
        where: { id, organizationId: context.organizationId },
      });
      if (deleted.count > 0) {
        await emit("api-keys.deleted", { apiKeyId: id }, { tx });
      }
      return deleted.count;
    });
    if (count > 0) {
      await trackAudit({
        ...auditActor(context),
        action: "api_key.deleted",
        entityType: "api_key",
        entityId: id,
        oldData: { name: key.name, displayPrefix: key.displayPrefix },
      });
    }
    return { success: true };
  },
});

export async function createApiKeyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string; plaintext: string }>> {
  return runCommand(createApiKey, input, confirmation);
}

export async function revokeApiKeyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(revokeApiKey, input, confirmation);
}

export async function deleteApiKeyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(deleteApiKey, input, confirmation);
}
