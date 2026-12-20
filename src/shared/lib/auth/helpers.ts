import "server-only";

import { headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/routing";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { readAuthoritativeSession } from "./request-auth";

async function readSession() {
  const { auth } = await import("@/shared/lib/auth");
  return auth.api.getSession({ headers: await headers() });
}

export async function getCurrentUser() {
  const session = await readSession();
  return session?.user ?? null;
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) {
    return redirect({ href: "/sign-in", locale: await getLocale() });
  }
  return user;
}

export async function getAdminUserOrNull() {
  const session = await readAuthoritativeSession();
  if (!session) {
    return redirect({ href: "/sign-in", locale: await getLocale() });
  }
  const user = session.user;
  if (isGlobalAdmin(user.role)) {
    return user;
  }
  logger.warn("global admin access refused", { userId: user.id });
  return null;
}

export async function getImpersonatedByUserId(): Promise<string | null> {
  const session = await readSession();
  const sessionRow = session?.session as
    { impersonatedBy?: string | null } | undefined;
  return sessionRow?.impersonatedBy ?? null;
}

async function readImpersonationReason(sessionId: string) {
  const row = await prisma.session.findUniqueOrThrow({
    where: { id: sessionId },
    select: { impersonationReason: true },
  });
  return row.impersonationReason;
}

export async function getCurrentUserWithImpersonation(): Promise<{
  user: Awaited<ReturnType<typeof getCurrentUser>>;
  impersonatedBy: string | null;
  expiresAt: Date | null;
  impersonationReason: string | null;
}> {
  const session = await readSession();
  const sessionRow = session?.session as
    | { id: string; impersonatedBy?: string | null; expiresAt?: Date | string }
    | undefined;
  const impersonatedBy = sessionRow?.impersonatedBy ?? null;
  return {
    user: session?.user ?? null,
    impersonatedBy,
    expiresAt: sessionRow?.expiresAt ? new Date(sessionRow.expiresAt) : null,
    impersonationReason:
      sessionRow && impersonatedBy !== null
        ? await readImpersonationReason(sessionRow.id)
        : null,
  };
}
