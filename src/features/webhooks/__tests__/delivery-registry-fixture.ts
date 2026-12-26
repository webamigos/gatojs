import type { CoreEnv } from "@gatojs/env";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { clearProjectEnv } from "@/test/project-env";
import { SUBSCRIBER_JOB } from "./queue-probe-fixture";
import { webhooksProbeRegistry } from "./webhooks-registry-fixture";

const UNIT_ENV = {
  DATABASE_URL: "postgresql://memory.invalid/webhooks_test",
  BETTER_AUTH_SECRET: "unit-secret-".padEnd(48, "x"),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Test <noreply@example.com>",
  ENCRYPTION_MASTER_KEY: "1f".repeat(32),
};

export function setUnitEnv(): void {
  clearProjectEnv();
  Object.assign(process.env, UNIT_ENV);
}

function queuedSubscriber(event: string) {
  return {
    id: `queue.${event}`,
    queued: {
      job: SUBSCRIBER_JOB,
      payload: ({ name, payload }: AnyDomainEvent) => ({
        event: name,
        data: payload,
      }),
    },
  };
}

export async function deliveryRegistry(env: Partial<CoreEnv> = {}) {
  const registry = await webhooksProbeRegistry({
    env,
    gatoConfig: {
      security: { outbound: { allowedHosts: ["*.example.com"] } },
    },
  });
  return {
    ...registry,
    moduleSubscribers: [
      ...registry.moduleSubscribers,
      {
        module: "queue",
        value: {
          "webhooks.delivery-resent": queuedSubscriber("delivery-resent"),
          "webhooks.test-sent": queuedSubscriber("test-sent"),
          "webhooks.endpoint-disabled": queuedSubscriber("endpoint-disabled"),
        },
      },
    ],
    jobRuntimes: [{}],
    moduleSetups: [],
    moduleMailAttachmentSources: [],
    projectMessageOverrides: null,
    messageNamespaces: ["webhooks"],
    coreMessages: {
      pl: () => import("@/app/messages/pl.json").then((file) => file.default),
      en: () => import("@/app/messages/en.json").then((file) => file.default),
    },
    moduleMessages: {
      pl: [
        {
          key: "webhooks",
          load: () => import("../i18n/pl.json").then((file) => file.default),
        },
      ],
      en: [
        {
          key: "webhooks",
          load: () => import("../i18n/en.json").then((file) => file.default),
        },
      ],
    },
  };
}
