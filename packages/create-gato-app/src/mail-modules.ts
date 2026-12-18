import type { MailAnswer } from "./questions.js";

const MODULE_BY_PROVIDER: Record<MailAnswer["provider"], string | null> = {
  smtp: null,
  console: null,
  resend: "mail-resend",
  ses: "mail-ses",
};

export function mailModules(
  mail: MailAnswer,
  available: readonly string[],
): string[] {
  const module = MODULE_BY_PROVIDER[mail.provider];
  const present = available.filter((name) => name === module);
  if (mail.provider === "ses" && present.length === 0) {
    throw new Error(
      "--mail-provider ses needs GatoJS with the mail-ses module",
    );
  }
  return present;
}
