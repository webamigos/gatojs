import { parseArgs } from "node:util";
import { trackAudit } from "@/shared/lib/audit";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import { emitEvent } from "@/shared/lib/events";
import { prisma } from "@/shared/lib/prisma";
import { applyRemove } from "@/features/users/services/commands/account-write";
import { hasSecondaryStorage } from "@/features/users/services/commands/has-secondary-storage";

export type AdminRemoveOptions = {
  email: string;
  yes: boolean;
  confirm: (question: string) => Promise<boolean>;
};

export class AdminRemoveError extends Error {
  name = "AdminRemoveError";
}

export function parseAdminRemoveArgs(argv: string[]): {
  email: string;
  yes: boolean;
} {
  const { values } = parseArgs({
    args: argv,
    options: {
      email: { type: "string" },
      yes: { type: "boolean", default: false },
    },
  });
  if (!values.email) {
    throw new AdminRemoveError("Pass --email");
  }
  return { email: values.email, yes: values.yes };
}

async function auditRemoval(
  userId: string,
  organizationIds: string[],
): Promise<void> {
  for (const organizationId of organizationIds) {
    await trackAudit({
      organizationId,
      actorUserId: null,
      action: "user.removed",
      entityType: "user",
      entityId: userId,
    });
  }
}

export async function adminRemove(options: AdminRemoveOptions): Promise<void> {
  const email = options.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new AdminRemoveError(`No user with email ${options.email}`);
  }

  const approved =
    options.yes ||
    (await options.confirm(
      `Permanently remove ${user.email} and their sessions and memberships? [y/N]`,
    ));
  if (!approved) {
    throw new AdminRemoveError("Aborted");
  }

  if (await hasSecondaryStorage()) {
    throw new AdminRemoveError(
      "Secondary storage keeps sessions that this script cannot end; removing a user is not supported with secondaryStorage",
    );
  }

  let deliverAfterCommit: () => Promise<void> = async () => undefined;
  const { outcome, organizationIds } = await applyRemove({
    userId: user.id,
    actorUserId: null,
    readRole: user.role,
    now: new Date(),
    actorIsSuperadmin: true,
    targetIsGlobalAdmin: isGlobalAdmin(user.role),
    onApplied: async (tx) => {
      const { afterCommit } = await emitEvent(
        { organizationId: null, actorUserId: null },
        "users.removed",
        { userId: user.id },
        { tx },
      );
      deliverAfterCommit = afterCommit;
    },
  });
  if (outcome === "last-admin") {
    throw new AdminRemoveError(
      "You cannot suspend, demote or remove the last active administrator",
    );
  }
  if (outcome === "last-owner") {
    throw new AdminRemoveError(
      "You cannot remove the only owner of an organization. Transfer ownership or delete the organization first",
    );
  }
  if (outcome === "lost-write") {
    throw new AdminRemoveError("Could not remove the user");
  }

  await auditRemoval(user.id, organizationIds);
  await deliverAfterCommit();
}
