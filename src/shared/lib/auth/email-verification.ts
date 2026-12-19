import type { Locale } from "@/i18n/config";
import { EMAIL_VERIFIED_CALLBACK_PATH } from "@/shared/lib/app/email-verification";

export const EMAIL_VERIFICATION_EXPIRES_IN_SECONDS = 86400;

export function withVerifiedCallback(verifyUrl: string): string {
  const url = new URL(verifyUrl);
  url.searchParams.set("callbackURL", EMAIL_VERIFIED_CALLBACK_PATH);
  return url.toString();
}

type MailLibrary = typeof import("@/shared/lib/mail");
type CoreEmails = typeof import("@/shared/lib/mail/emails");

export type SendCoreMail = (
  request: Request | undefined,
  send: (
    mail: MailLibrary,
    emails: CoreEmails,
    locale: Locale,
  ) => ReturnType<MailLibrary["sendEmail"]>,
) => Promise<void>;

export async function sendVerificationEmailUnlessVerified(
  data: { user: { email: string; emailVerified: boolean }; url: string },
  request: Request | undefined,
  send: SendCoreMail,
): Promise<void> {
  if (data.user.emailVerified) {
    return;
  }
  await send(request, (mail, emails, locale) =>
    mail.sendEmail({
      template: emails.emailVerificationEmail,
      to: data.user.email,
      props: { verifyUrl: withVerifiedCallback(data.url) },
      locale,
    }),
  );
}
