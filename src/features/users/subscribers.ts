import { defaultLocale } from "@/i18n/config";
import { MessageOverrideError } from "@/i18n/message-overrides";
import { defineSubscribers, type EventOf } from "@/shared/lib/events";
import { logger } from "@/shared/lib/logger";
import { sendEmail } from "@/shared/lib/mail";
import { prisma } from "@/shared/lib/prisma";
import { formatDateTime, resolveTimezone } from "@/shared/lib/timezone";
import { impersonationNoticeAppTimezone } from "./impersonation-notice-app-timezone";
import { isImpersonationNoticeEnabled } from "./impersonation-notice-enabled";
import { impersonationNoticeEmail } from "./emails/impersonation-notice";

const MAX_REMEMBERED_SESSIONS = 1000;
const handledSessions = new Map<string, Promise<void>>();

type StartedEvent = EventOf<"users.impersonation-started">;

function remember(sessionId: string, run: () => Promise<void>) {
  const pending = run();
  handledSessions.set(sessionId, pending);
  if (handledSessions.size > MAX_REMEMBERED_SESSIONS) {
    const oldest = handledSessions.keys().next().value;
    if (oldest !== undefined) {
      handledSessions.delete(oldest);
    }
  }
  return pending;
}

async function notifyTarget(event: StartedEvent) {
  const { targetUserId, sessionId, expiresAt } = event.payload;
  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: { userId: true, impersonatedBy: true, createdAt: true },
  });
  if (!session || session.userId !== targetUserId || !session.impersonatedBy) {
    logger.warn("Impersonation notice skipped: session does not match", {
      sessionId,
      organizationId: event.organizationId,
    });
    return;
  }
  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { email: true },
  });
  if (!target) {
    return;
  }
  if (!target.email) {
    logger.warn("Impersonation notice skipped: the user has no email", {
      sessionId,
      organizationId: event.organizationId,
    });
    return;
  }
  const [actor, organization] = await Promise.all([
    event.actorUserId
      ? prisma.user.findUnique({
          where: { id: event.actorUserId },
          select: { role: true },
        })
      : null,
    prisma.organization.findUnique({
      where: { id: event.organizationId },
      select: { name: true, timezone: true },
    }),
  ]);
  const timeZone = resolveTimezone(
    organization?.timezone,
    await impersonationNoticeAppTimezone(),
  );
  const format = (date: Date) =>
    formatDateTime(date, { timeZone, locale: defaultLocale });
  const result = await sendEmail({
    template: impersonationNoticeEmail,
    to: target.email,
    props: {
      organizationName: organization?.name ?? "",
      startedAt: format(session.createdAt),
      latestEndAt: format(new Date(expiresAt)),
      actor: actor?.role === "superadmin" ? "service-team" : "administrator",
    },
    locale: defaultLocale,
    organizationId: event.organizationId,
  });
  if (!result.ok) {
    logger.error("Impersonation notice was not sent", {
      sessionId,
      code: result.code,
      organizationId: event.organizationId,
    });
  }
}

async function handleStarted(event: StartedEvent) {
  if (!(await isImpersonationNoticeEnabled())) {
    return;
  }
  const { sessionId } = event.payload;
  const existing = handledSessions.get(sessionId);
  if (existing) {
    await existing;
    return;
  }
  await remember(sessionId, async () => {
    try {
      await notifyTarget(event);
    } catch (error) {
      if (error instanceof MessageOverrideError) {
        logger.error("Impersonation notice failed: invalid message overrides", {
          sessionId,
          organizationId: event.organizationId,
          code: "MESSAGE_OVERRIDES_INVALID",
          err: error,
        });
        return;
      }
      logger.error("Impersonation notice failed", {
        sessionId,
        organizationId: event.organizationId,
        err: error,
      });
    }
  });
}

export const subscribers = defineSubscribers({
  "users.impersonation-started": {
    id: "users.impersonation-notice",
    run: handleStarted,
  },
});
