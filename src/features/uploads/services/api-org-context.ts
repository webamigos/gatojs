import { headers } from "next/headers";
import { isSuspended } from "@/shared/lib/auth/account-status";
import {
  getOrgContext,
  NoOrganizationError,
} from "@/shared/lib/auth/org-context";
import type { ApiOrgContextResult } from "../contracts/upload.types";

async function hasActiveSession(): Promise<boolean> {
  const { auth } = await import("@/shared/lib/auth");
  const session = await auth.api.getSession({
    headers: await headers(),
    query: { disableCookieCache: true },
  });
  if (!session?.user) {
    return false;
  }
  const { banned = null, banExpires = null } = session.user;
  return !isSuspended({ banned, banExpires }, new Date());
}

export async function readOrgContextForApi(): Promise<ApiOrgContextResult> {
  if (!(await hasActiveSession())) {
    return { ok: false, status: 401 };
  }
  try {
    return { ok: true, context: await getOrgContext() };
  } catch (error) {
    if (error instanceof NoOrganizationError) {
      return { ok: false, status: 403 };
    }
    throw error;
  }
}
