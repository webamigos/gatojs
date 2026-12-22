import { webhooksProbeRegistry } from "./webhooks-registry-fixture";

const UNIT_ENV = {
  DATABASE_URL: "postgresql://memory.invalid/webhooks_test",
  BETTER_AUTH_SECRET: "unit-secret-".padEnd(48, "x"),
  APP_URL: "http://localhost:3000",
  EMAIL_FROM: "Gato Test <noreply@example.com>",
  ENCRYPTION_MASTER_KEY: "1f".repeat(32),
};

export function setUnitEnv(): void {
  Object.assign(process.env, UNIT_ENV);
}

export async function deliveryRegistry() {
  return {
    ...(await webhooksProbeRegistry({
      gatoConfig: {
        security: { outbound: { allowedHosts: ["*.example.com"] } },
      },
    })),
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
