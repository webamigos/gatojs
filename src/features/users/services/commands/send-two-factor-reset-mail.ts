import type { Locale } from "@/i18n/config";
import { logger } from "@/shared/lib/logger";
import { sendEmail } from "@/shared/lib/mail";
import { twoFactorChangedEmail } from "@/shared/lib/mail/emails";

export async function sendTwoFactorResetMail(input: {
  userId: string;
  email: string;
  locale: Locale;
}): Promise<boolean> {
  const { userId, email, locale } = input;
  try {
    // WHY: a queued mail always reports success, and the admin must learn that it was not sent.
    const result = await sendEmail({
      template: twoFactorChangedEmail,
      to: email,
      props: { change: "reset", remaining: null, otherSessionsEnded: false },
      locale,
      delivery: "direct",
    });
    if (!result.ok) {
      logger.warn("[USERS] two-factor reset mail failed", {
        userId,
        code: result.code,
      });
    }
    return result.ok;
  } catch (error) {
    logger.error("[USERS] two-factor reset mail failed", { userId, error });
    return false;
  }
}
