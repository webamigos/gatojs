import { z } from "zod";
import { userNameSchema } from "@/shared/lib/auth/user-profile-rules";

export const accountNameSchema = z.object({
  name: userNameSchema,
});

export type AccountNameValues = z.infer<typeof accountNameSchema>;
