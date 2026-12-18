import {
  resolveMailConfig,
  type MailConfig,
  type MailEnv,
  type MailTransportDescriptor,
} from "@gatojs/env";
import { smtpTransport } from "./smtp-transport";
import type { MailTransport } from "./transport";

export type LoadedMailTransports = {
  transports: ReadonlyMap<string, MailTransport>;
  descriptors: readonly MailTransportDescriptor[];
};

export async function loadMailTransports(): Promise<LoadedMailTransports> {
  // WHY: the server registry loads subscribers and job handlers that import the mail API.
  const { moduleMailTransports, mailTransportDescriptors } =
    await import("@/server-registry.generated");
  const entries: readonly { module: string; value: MailTransport }[] =
    moduleMailTransports;
  return {
    transports: new Map(entries.map(({ value }) => [value.id, value])),
    descriptors: mailTransportDescriptors,
  };
}

export function transportFor(
  config: Exclude<MailConfig, { provider: "console" }>,
  transports: ReadonlyMap<string, MailTransport>,
): MailTransport {
  if (config.provider === "smtp") {
    return smtpTransport(config.transport);
  }
  const transport = transports.get(config.id);
  if (transport === undefined) {
    throw new Error(`mail transport "${config.id}" is not loaded`);
  }
  return transport;
}

function detectionValues(
  env: Record<string, unknown>,
  descriptors: readonly MailTransportDescriptor[],
): Record<string, unknown> {
  return Object.fromEntries(
    descriptors.flatMap(({ detectFrom }) =>
      detectFrom === undefined
        ? []
        : [[detectFrom, env[detectFrom] ?? process.env[detectFrom]]],
    ),
  );
}

export function resolveTransportConfig(
  env: MailEnv & Record<string, unknown>,
  descriptors: readonly MailTransportDescriptor[],
): MailConfig {
  return resolveMailConfig(
    {
      MAIL_PROVIDER: env.MAIL_PROVIDER,
      SMTP_URL: env.SMTP_URL,
      SMTP_HOST: env.SMTP_HOST,
      SMTP_PORT: env.SMTP_PORT,
      SMTP_USER: env.SMTP_USER,
      SMTP_PASS: env.SMTP_PASS,
      SMTP_SECURE: env.SMTP_SECURE,
      ...detectionValues(env, descriptors),
    },
    { mailTransports: descriptors },
  );
}
