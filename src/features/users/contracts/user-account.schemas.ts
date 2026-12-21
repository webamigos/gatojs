import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { globalAdminMayAssign } from "./organization-role-rule";
import { inviteUserFormSchema } from "./invite-user-form.schemas";

const ROLE_NOT_ASSIGNABLE = "users.role-not-assignable";

export const ORGANIZATION_ROLE_MAX_LENGTH = 64;

export const inviteUserSchema = inviteUserFormSchema.extend({
  role: inviteUserFormSchema.shape.role.refine(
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
