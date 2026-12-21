import { z } from "zod";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { userNameSchema } from "@/shared/lib/auth/user-profile-rules";

export const inviteUserFormSchema = z.object({
  name: userNameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: z.string().default(ORG_ROLES.MEMBER),
});

export type InviteUserFormValues = z.infer<typeof inviteUserFormSchema>;
