import { env } from "@/env";
import type { Locale } from "@/i18n/config";
import type { SendEmailResult } from "@/shared/lib/mail";
import { createInvitationLinkValue } from "./invitation-link";

export interface InvitationMail {
  id: string;
  email: string;
  organizationName: string;
  inviterName?: string;
  locale: Locale;
}

export async function sendInvitationMail({
  id,
  email,
  organizationName,
  inviterName,
  locale,
}: InvitationMail): Promise<SendEmailResult> {
  const [{ sendEmail }, { organizationInvitationEmail }] = await Promise.all([
    import("@/shared/lib/mail"),
    import("@/shared/lib/mail/emails"),
  ]);
  return sendEmail({
    template: organizationInvitationEmail,
    to: email,
    props: {
      organizationName,
      inviterName,
      acceptUrl: `${env.APP_URL.replace(/\/$/, "")}/accept-invitation/${createInvitationLinkValue({ id, email })}`,
    },
    locale,
  });
}
