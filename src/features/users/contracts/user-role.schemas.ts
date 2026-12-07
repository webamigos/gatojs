import { z } from "zod";
import { USER_ROLES } from "@/shared/lib/auth/roles";

export const setUserRoleSchema = z.object({
  userId: z.string().min(1),
  role: z.enum([USER_ROLES.USER, USER_ROLES.ADMIN, USER_ROLES.SUPERADMIN]),
});

export type SetUserRoleValues = z.infer<typeof setUserRoleSchema>;
