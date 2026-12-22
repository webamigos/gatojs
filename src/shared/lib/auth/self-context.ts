import { codedError } from "@/shared/lib/commands/command-errors";
import { readAuthoritativeSession } from "./request-auth";
import { toUserRole, type UserRole } from "./roles";

export interface SelfContext {
  readonly scope: "self";
  readonly userId: string;
  readonly userRole: UserRole;
  readonly impersonatedBy: string | null;
}

export async function getSelfContext(): Promise<SelfContext> {
  const session = await readAuthoritativeSession();
  if (!session) {
    throw codedError("core.session-expired");
  }
  return Object.freeze({
    scope: "self",
    userId: session.user.id,
    userRole: toUserRole(session.user.role),
    impersonatedBy: session.session.impersonatedBy ?? null,
  });
}
