import type { MailConfig, MailTransportDescriptor } from "@gatojs/env";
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
