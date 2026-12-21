import { z } from "zod";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { idSchema } from "@/shared/lib/ids";
import { userNameSchema } from "@/shared/lib/auth/user-profile-rules";
import { globalAdminMayAssign } from "./organization-role-rule";

const ROLE_NOT_ASSIGNABLE = "users.role-not-assignable";

export const ORGANIZATION_ROLE_MAX_LENGTH = 64;

export const inviteUserSchema = z.object({
  name: userNameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z
    .string()
    .default(ORG_ROLES.MEMBER)
    .refine(
      (role) =>
        globalAdminMayAssign({ requestedRole: role, targetCurrentRole: null }),
      ROLE_NOT_ASSIGNABLE,
    ),
});

export type InviteUserValues = z.infer<typeof inviteUserSchema>;

export const setOrganizationRoleSchema = z.object({
  userId: idSchema,
  role: z.string().min(1).max(ORGANIZATION_ROLE_MAX_LENGTH),
});

export type SetOrganizationRoleValues = z.infer<
  typeof setOrganizationRoleSchema
>;
