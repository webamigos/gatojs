import { z } from "zod";

export const acceptInvitationSchema = z.object({
  invitationId: z.string().min(1).max(128),
});

export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
