import { z } from "zod";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { isDeclaredRole } from "@/shared/lib/auth/role-catalog";
import { defineEvents, userEvent } from "./define-events";

export const MAX_STORED_ROLE_LENGTH = 64;

const orgRole = z
  .string()
  .refine((value) => isDeclaredRole(roleCatalog, value));

const storedOrgRole = z.string().max(MAX_STORED_ROLE_LENGTH);

const globalRole = z.enum(["user", "admin", "superadmin"]);

export const coreEvents = defineEvents({
  "organizations.created": z.object({
    name: z.string(),
    slug: z.string(),
    ownerUserId: z.string(),
  }),
  "organizations.deleted": z.object({
    name: z.string(),
  }),
  "organizations.member-added": z.object({
    memberId: z.string(),
    userId: z.string(),
    role: orgRole,
  }),
  "organizations.member-removed": z.object({
    memberId: z.string(),
    userId: z.string(),
    role: storedOrgRole,
  }),
  "organizations.member-role-changed": z.object({
    memberId: z.string(),
    userId: z.string(),
    previousRole: storedOrgRole,
    role: orgRole,
  }),
  "organizations.timezone-changed": z.object({
    previous: z.string().nullable(),
    timezone: z.string().nullable(),
  }),
  "users.invited": z.object({
    invitationId: z.string(),
    email: z.string(),
    role: orgRole,
  }),
  "users.invitation-accepted": z.object({
    invitationId: z.string(),
    userId: z.string(),
  }),
  "users.invitation-canceled": z.object({
    invitationId: z.string(),
  }),
  "users.invitation-resent": z.object({
    invitationId: z.string(),
    email: z.string(),
    role: orgRole,
  }),
  "users.banned": userEvent(
    z.object({
      userId: z.string(),
      reason: z.string(),
      expiresAt: z.string().nullable(),
    }),
  ),
  "users.unbanned": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "users.password-reset-sent": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "users.sessions-revoked": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "users.removed": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "users.role-changed": userEvent(
    z.object({
      userId: z.string(),
      previousRole: globalRole,
      role: globalRole,
    }),
  ),
  "users.two-factor-reset": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "users.impersonation-started": z.object({
    targetUserId: z.string(),
    reason: z.string(),
    sessionId: z.string(),
    expiresAt: z.string(),
  }),
  "users.impersonation-stopped": z.object({
    targetUserId: z.string(),
    sessionId: z.string(),
    durationSeconds: z.number().int().nonnegative(),
    endedBy: z.literal("actor"),
  }),
  "account.profile-updated": userEvent(
    z.object({
      userId: z.string(),
      fields: z.array(z.string()).min(1),
    }),
  ),
  "account.password-changed": userEvent(
    z.object({
      userId: z.string(),
      method: z.enum(["change", "reset"]),
      otherSessionsRevoked: z.boolean(),
    }),
  ),
  "account.sessions-revoked": userEvent(
    z.object({
      userId: z.string(),
      currentSessionKept: z.boolean(),
    }),
  ),
  "account.two-factor-enabled": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "account.two-factor-disabled": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "account.backup-codes-regenerated": userEvent(
    z.object({
      userId: z.string(),
    }),
  ),
  "account.backup-code-used": userEvent(
    z.object({
      userId: z.string(),
      remaining: z.number().int().nonnegative(),
    }),
  ),
  "auth.signed-up": z.object({
    userId: z.string(),
    email: z.string(),
  }),
});
