"use server";

import { headers } from "next/headers";
import { auth } from "@/shared/lib/auth";
import { roleFromStored } from "@/shared/lib/auth/admin-guard";
import { forwardAuthCookies } from "@/shared/lib/auth/forward-auth-cookies";
import { canImpersonate } from "@/shared/lib/auth/impersonation-policy";
import { forgetRequestAuth } from "@/shared/lib/auth/request-auth";
import { withImpersonationStart } from "@/shared/lib/auth/impersonation-start-scope";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { failure } from "@/shared/lib/commands/command-errors";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { env } from "@/env";
import { getDefaultActiveOrganizationId } from "@/features/organizations/services/queries/default-organization-query";
import {
  ACCOUNT_ACTION_CODES,
  invalidInputCode,
} from "../../contracts/user-suspension.messages";
import { startImpersonationSchema } from "../../contracts/user-impersonation.schemas";

type StartImpersonationResult = OperationResult<{ userId: string }>;

function createdSessionId(started: unknown): string | null {
  const id = (started as { response?: { session?: { id?: unknown } } }).response
    ?.session?.id;
  return typeof id === "string" ? id : null;
}

async function revokeCreatedSession(sessionId: string | null): Promise<void> {
  if (sessionId === null) {
    return;
  }
  await prisma.session.deleteMany({ where: { id: sessionId } });
}

async function startAsTarget(
  reason: string,
  userId: string,
  actorUserId: string,
): Promise<StartImpersonationResult> {
  let sessionId: string | null = null;
  try {
    const started = await withImpersonationStart(reason, async () =>
      auth.api.impersonateUser({
        body: { userId },
        headers: await headers(),
        returnHeaders: true,
      }),
    );
    forgetRequestAuth();
    sessionId = createdSessionId(started);
    await forwardAuthCookies(started.headers);
    return { success: true, data: { userId } };
  } catch (error) {
    forgetRequestAuth();
    logger.error("[USERS] Impersonation start failed", {
      err: error,
      actorUserId,
      userId,
    });
    await revokeCreatedSession(sessionId).catch((revokeError: unknown) => {
      logger.error("[USERS] Impersonation session revoke failed", {
        err: revokeError,
        actorUserId,
        userId,
      });
    });
    return failure("users.impersonation-start-failed");
  }
}

const startImpersonation = defineCommand({
  key: "users.start-impersonation",
  blockedWhenImpersonating: true,
  module: "users",
  access: "global-admin",
  input: startImpersonationSchema,
  failureCode: "users.impersonation-start-failed",
  deniedCode: "core.denied",
  invalidInputCode,
  run: async (
    { userId, reason },
    context,
  ): Promise<StartImpersonationResult> => {
    if (context.impersonatedBy !== null) {
      return failure(ACCOUNT_ACTION_CODES.impersonating);
    }
    if (userId === context.userId) {
      return failure(ACCOUNT_ACTION_CODES.self);
    }
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (target === null) {
      return failure(ACCOUNT_ACTION_CODES.notFound);
    }
    const allowed = canImpersonate({
      actorRole: context.userRole,
      targetRole: roleFromStored(target.role),
      adminImpersonation: env.ADMIN_IMPERSONATION,
    });
    if (!allowed) {
      return failure(ACCOUNT_ACTION_CODES.denied);
    }
    if ((await getDefaultActiveOrganizationId(userId)) === null) {
      return failure("users.impersonation-no-organization");
    }
    return startAsTarget(reason, userId, context.userId);
  },
});

export async function startImpersonationCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<StartImpersonationResult> {
  return runCommand(startImpersonation, input, confirmation);
}
