import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import {
  isAccountAuditEvent,
  type AccountAuditEvent,
  type AuditEvent,
  type OrganizationAuditEvent,
} from "@/shared/lib/audit";
import { redactSensitive } from "./redact";

function toJson(value: unknown) {
  return redactSensitive(value) as Prisma.InputJsonValue | undefined;
}

async function writeAccountRow(event: AccountAuditEvent): Promise<void> {
  await prisma.accountAuditLog.create({
    data: {
      subjectUserId: event.subjectUserId,
      actorUserId: event.actorUserId,
      impersonatedBy: event.impersonatedBy ?? null,
      action: event.action,
      oldData: toJson(event.oldData),
      newData: toJson(event.newData),
      channel: event.channel ?? "WEB",
    },
  });
}

async function writeOrganizationRow(
  event: OrganizationAuditEvent,
): Promise<void> {
  await prisma.auditLog.create({
    data: {
      organizationId: event.organizationId,
      userId: event.actorUserId,
      action: event.action,
      entityType: event.entityType,
      entityId: event.entityId ?? null,
      oldData: toJson(event.oldData),
      newData: toJson(event.newData),
      channel: event.channel ?? "WEB",
      credentialId: event.credentialId ?? null,
      serviceMode: event.serviceMode ?? false,
      impersonatedBy: event.impersonatedBy ?? null,
    },
  });
}

export async function writeAuditLog(event: AuditEvent): Promise<void> {
  if (isAccountAuditEvent(event)) {
    await writeAccountRow(event);
    return;
  }
  await writeOrganizationRow(event);
}
