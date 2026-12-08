import { z } from "zod";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { defineEvents } from "./define-events";

const orgRole = z.enum([ORG_ROLES.OWNER, ORG_ROLES.ADMIN, ORG_ROLES.MEMBER]);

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
    role: orgRole,
  }),
  "organizations.member-role-changed": z.object({
    memberId: z.string(),
    userId: z.string(),
    previousRole: orgRole,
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
  "users.banned": z.object({
    userId: z.string(),
    reason: z.string(),
    expiresAt: z.string().nullable(),
  }),
  "users.unbanned": z.object({
    userId: z.string(),
  }),
  "users.password-reset-sent": z.object({
    userId: z.string(),
  }),
  "users.sessions-revoked": z.object({
    userId: z.string(),
  }),
  "users.removed": z.object({
    userId: z.string(),
  }),
  "auth.signed-up": z.object({
    userId: z.string(),
    email: z.string(),
  }),
});
