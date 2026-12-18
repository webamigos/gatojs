import type { MailAnswer } from "./questions.js";

const MODULE_BY_PROVIDER: Partial<Record<MailAnswer["provider"], string>> = {
  resend: "mail-resend",
  ses: "mail-ses",
};

export function mailModules(
  mail: MailAnswer,
  available: readonly string[],
): string[] {
  const module = MODULE_BY_PROVIDER[mail.provider];
  if (module === undefined) {
    return [];
  }
  if (available.includes(module)) {
    return [module];
  }
  if (mail.provider === "ses") {
    throw new Error(
      `--mail-provider ses needs GatoJS with the ${module} module`,
    );
  }
  return [];
}
