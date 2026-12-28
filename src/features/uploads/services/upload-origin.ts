import { auditActor, type OrganizationAuditEvent } from "@/shared/lib/audit";
import { eventOrigin } from "@/shared/lib/events";
import type { OrganizationJobContext } from "@/shared/lib/jobs";
import type {
  ApiKeyUploadContext,
  ServerUploadContext,
  UploadTransaction,
} from "../contracts/server-upload.types";

export interface UploadOrigin {
  authorId: string | null;
  event: Omit<ReturnType<typeof eventOrigin>, "actorUserId"> & {
    actorUserId: string | null;
  };
  audit: Omit<
    OrganizationAuditEvent,
    "action" | "entityType" | "entityId" | "oldData" | "newData"
  >;
}

export function isJob(
  context: ServerUploadContext,
): context is OrganizationJobContext {
  return Object.hasOwn(context, "jobId");
}

function isApiKey(
  context: ServerUploadContext,
): context is ApiKeyUploadContext {
  return Object.hasOwn(context, "apiKeyId");
}

async function existingUserId(
  tx: Pick<UploadTransaction, "user">,
  userId: string | null,
): Promise<string | null> {
  if (userId === null) {
    return null;
  }
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  return user?.id ?? null;
}

export async function resolveUploadOrigin(
  tx: Pick<UploadTransaction, "user">,
  context: ServerUploadContext,
): Promise<UploadOrigin> {
  const { organizationId } = context;
  if (isJob(context)) {
    const { serviceMode } = context;
    // WHY: a job can run after the account of its person was deleted; the foreign key error of
    // the insert would break the transaction of the caller.
    const actorUserId = await existingUserId(tx, context.actorUserId);
    const event = { organizationId, actorUserId, serviceMode };
    return {
      authorId: actorUserId,
      event,
      audit: { ...event, channel: "SYSTEM" },
    };
  }
  if (isApiKey(context)) {
    const event = { organizationId, actorUserId: null };
    return {
      authorId: null,
      event,
      audit: { ...event, channel: "API", credentialId: context.apiKeyId },
    };
  }
  return {
    authorId: context.userId,
    event: eventOrigin(context),
    audit: auditActor(context),
  };
}
