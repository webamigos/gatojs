import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import type { SecretConfig } from "better-auth/crypto";
import { userEventOrigin } from "@/shared/lib/events/define-events";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type { SendCoreMail } from "./email-verification";
import { emitLogged } from "./events-plugin";
import { countBackupCodes } from "./two-factor-backup-codes";
import { twoFactorChangeOf, type TwoFactorChange } from "./two-factor-change";
import { TWO_FACTOR_AUTH_PATHS } from "./two-factor-paths";
import { endUserSessions } from "./user-sessions";

type ReportedChange =
  | { change: Exclude<TwoFactorChange, "backup-code-used">; remaining: null }
  | { change: "backup-code-used"; remaining: number };

async function endOtherSessions(input: {
  path: string;
  userId: string;
  currentSessionId: string;
}): Promise<boolean> {
  const { path, userId, currentSessionId } = input;
  try {
    await endUserSessions(prisma, userId, {
      exceptSessionId: currentSessionId,
    });
    return true;
  } catch (error) {
    logger.error("[AUTH] Other sessions could not be ended", {
      path,
      userId,
      error,
    });
    return false;
  }
}

async function remainingBackupCodes(input: {
  path: string;
  userId: string;
  key: string | SecretConfig;
}): Promise<number | null> {
  const { path, userId, key } = input;
  try {
    const { backupCodes } = await prisma.twoFactor.findUniqueOrThrow({
      where: { userId },
      select: { backupCodes: true },
    });
    return await countBackupCodes(backupCodes, key);
  } catch (error) {
    logger.error("[AUTH] Backup codes left could not be counted", {
      path,
      userId,
      error,
    });
    return null;
  }
}

async function reportedChange(
  change: TwoFactorChange,
  source: { path: string; userId: string; key: string | SecretConfig },
): Promise<ReportedChange | null> {
  if (change !== "backup-code-used") {
    return { change, remaining: null };
  }
  const remaining = await remainingBackupCodes(source);
  return remaining === null ? null : { change, remaining };
}

async function emitChange(
  path: string,
  userId: string,
  reported: ReportedChange,
): Promise<void> {
  const self = userEventOrigin({ userId, impersonatedBy: null });
  switch (reported.change) {
    case "enabled":
      return emitLogged(path, {
        origin: self,
        name: "account.two-factor-enabled",
        payload: { userId },
      });
    case "disabled":
      return emitLogged(path, {
        origin: self,
        name: "account.two-factor-disabled",
        payload: { userId },
      });
    case "backup-codes-regenerated":
      return emitLogged(path, {
        origin: self,
        name: "account.backup-codes-regenerated",
        payload: { userId },
      });
    case "backup-code-used":
      return emitLogged(path, {
        origin: self,
        name: "account.backup-code-used",
        payload: { userId, remaining: reported.remaining },
      });
  }
}

export function createTwoFactorEventsPlugin(send: SendCoreMail) {
  return {
    id: "gato-two-factor-events",
    hooks: {
      after: [
        {
          matcher: (context) =>
            context.path !== undefined &&
            TWO_FACTOR_AUTH_PATHS.has(context.path),
          handler: createAuthMiddleware(async (ctx) => {
            // WHY: the session read before the change; reading it again would find the replaced
            // session gone.
            const { session: before, newSession } = ctx.context;
            const change = twoFactorChangeOf({
              path: ctx.path,
              returned: ctx.context.returned,
              sessionUser: before?.user ?? null,
              newSession: newSession?.session ?? null,
            });
            const current = newSession ?? before;
            if (change === null || !current) {
              return;
            }
            const { id: userId, email } = current.user;
            const otherSessionsEnded =
              (change === "enabled" || change === "disabled") &&
              (await endOtherSessions({
                path: ctx.path,
                userId,
                currentSessionId: current.session.id,
              }));
            const reported = await reportedChange(change, {
              path: ctx.path,
              userId,
              key: ctx.context.secretConfig,
            });
            if (reported === null) {
              return;
            }
            await emitChange(ctx.path, userId, reported);
            await send(ctx.request, (mail, emails, locale) =>
              mail.sendEmail({
                template: emails.twoFactorChangedEmail,
                to: email,
                props: { ...reported, otherSessionsEnded },
                locale,
              }),
            );
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
