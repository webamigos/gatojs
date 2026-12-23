"use server";

import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { requiresAuthoritativeSession } from "@/shared/lib/auth/session-gate";
import { assertServiceModeConfirmed } from "@/shared/lib/auth/service-mode";
import { requireModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { prisma } from "@/shared/lib/prisma";
import { runInRequestOrganization } from "@/shared/lib/tenant-scope";
import { resolveCommandResult } from "@/shared/lib/commands/command-errors";
import { handleCommandError } from "@/shared/utils/error-handling";
import type { OperationResult } from "@/shared/types/common";
import type { GuardState } from "../contracts/guard-state.types";
import { pagePathFromReferer } from "../contracts/guard-path";
import { isDevtoolsEnabled } from "./enabled";

const ADMIN_ROLES = ["admin", "superadmin"];

function isAdminRole(role: string | null): boolean {
  return role !== null && ADMIN_ROLES.includes(role);
}

export async function devtoolsGuardState(
  confirmation?: unknown,
): Promise<OperationResult<GuardState>> {
  if (!isDevtoolsEnabled()) {
    notFound();
  }
  requireModuleEnabled("devtools");
  const context = await getOrgContext();
  try {
    assertServiceModeConfirmed(context, confirmation);
    return await runInRequestOrganization(context, () =>
      readGuardState(context.userId),
    );
  } catch (error) {
    return resolveCommandResult(
      handleCommandError(error, { code: "devtools.guard-state-failed" }),
    );
  }
}

async function readGuardState(
  userId: string,
): Promise<OperationResult<GuardState>> {
  const now = new Date();
  const rows = await prisma.user.findMany({
    where: { OR: [{ id: userId }, { role: { in: ADMIN_ROLES } }] },
    select: { id: true, role: true, banned: true, banExpires: true },
  });
  const current = rows.find((row) => row.id === userId);
  if (!current) {
    throw new Error("Current user not found");
  }
  const admins = rows.filter((row) => isAdminRole(row.role));
  const activeAdmins = admins.filter(
    (admin) => !isSuspended(admin, now),
  ).length;
  const suspended = isSuspended(current, now);
  const path = pagePathFromReferer((await headers()).get("referer"));
  return {
    success: true,
    data: {
      suspended,
      banExpires: current.banExpires?.toISOString() ?? null,
      sessionGate: {
        authoritative: requiresAuthoritativeSession(path),
        path,
      },
      activeAdmins,
      isLastActiveAdmin:
        isAdminRole(current.role) && !suspended && activeAdmins === 1,
    },
  };
}
