import { z } from "zod";
import {
  invitationLinkValueOf,
  readInvitationLinkValue,
  type InvitationReference,
} from "@/shared/lib/auth/invitation-link-value";
import { idSchema } from "@/shared/lib/ids";

const invitationLinkValueSchema = z
  .string()
  .transform(readInvitationLinkValue)
  .pipe(z.custom<InvitationReference>((invitation) => invitation !== null))
  .transform(invitationLinkValueOf);

export const acceptInvitationSchema = z.object({
  invitationId: invitationLinkValueSchema,
});

export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const resendInvitationSchema = z.object({ invitationId: idSchema });
