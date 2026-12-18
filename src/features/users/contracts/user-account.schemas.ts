import { z } from "zod";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { userNameSchema } from "@/shared/lib/auth/user-profile-rules";

export const inviteUserSchema = z.object({
  name: userNameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.enum([ORG_ROLES.ADMIN, ORG_ROLES.MEMBER]).default(ORG_ROLES.MEMBER),
});

export type InviteUserValues = z.infer<typeof inviteUserSchema>;
