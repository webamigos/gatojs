import { resolveMailConfig, type MailConfig, type MailEnv } from "@gatojs/env";

export type LegacyMailConfig =
  | Exclude<MailConfig, { provider: "transport" }>
  | { provider: "resend"; apiKey: string };

const LEGACY_RESEND_TRANSPORT = {
  id: "resend",
  module: "core",
  enabled: true,
  detectFrom: "RESEND_API_KEY",
};

// WHY: Resend stays in core until the mail-resend module replaces it on the
// mail-transports integration branch; the core dispatch task deletes this file.
export function resolveLegacyMailConfig(
  env: MailEnv & { RESEND_API_KEY?: string },
): LegacyMailConfig {
  const config = resolveMailConfig(env, {
    mailTransports: [LEGACY_RESEND_TRANSPORT],
  });
  if (config.provider !== "transport") {
    return config;
  }
  if (config.id !== "resend") {
    throw new Error(`mail transport "${config.id}" is not loaded`);
  }
  if (!env.RESEND_API_KEY) {
    throw new Error('MAIL_PROVIDER is "resend" but RESEND_API_KEY is not set');
  }
  return { provider: "resend", apiKey: env.RESEND_API_KEY };
}
