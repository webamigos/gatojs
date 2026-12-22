import { createEnv, type CoreEnv } from "@gatojs/env";
import { envSchema as encryptionEnvSchema } from "@/features/encryption/env";
import type { AuditEvent } from "@/shared/lib/audit";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";

export const webhooksProbe = {
  audits: [] as AuditEvent[],
  delivered: [] as AnyDomainEvent[],
  reset(): void {
    webhooksProbe.audits.length = 0;
    webhooksProbe.delivered.length = 0;
  },
};

function record(event: AnyDomainEvent): void {
  webhooksProbe.delivered.push(event);
}

function envWith(overrides: Partial<CoreEnv>): CoreEnv {
  const env = createEnv([encryptionEnvSchema]);
  return new Proxy(env, {
    get: (target, key) =>
      Object.hasOwn(overrides, key)
        ? overrides[key as keyof CoreEnv]
        : target[key as keyof CoreEnv],
  });
}

export async function webhooksProbeRegistry(
  input: { gatoConfig?: GatoConfig; env?: Partial<CoreEnv> } = {},
) {
  const { events } = await import("@/features/webhooks/events");
  return {
    gatoConfig: input.gatoConfig ?? {},
    env: envWith(input.env ?? {}),
    authPlugins: [],
    auditSinks: [
      async (event: AuditEvent) => {
        webhooksProbe.audits.push(event);
      },
    ],
    logSinks: [],
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    moduleCommandHooks: [],
    moduleJobs: [],
    moduleSchedules: [],
    jobRuntimes: [],
    moduleEvents: [{ module: "webhooks", value: events }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "webhooks.endpoint-created": { id: "probe.created", run: record },
          "webhooks.endpoint-updated": { id: "probe.updated", run: record },
          "webhooks.endpoint-enabled": { id: "probe.enabled", run: record },
          "webhooks.endpoint-disabled": { id: "probe.disabled", run: record },
          "webhooks.secret-rotated": { id: "probe.rotated", run: record },
          "webhooks.endpoint-deleted": { id: "probe.deleted", run: record },
        },
      },
    ],
  };
}

export function deliveredEvents() {
  return webhooksProbe.delivered.map(({ name, payload }) => ({
    name,
    payload,
  }));
}
