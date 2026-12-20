import { createTranslator } from "next-intl";
import { messagesForLocale } from "../../../client/messages";
import type { DevtoolsSnapshot, ModuleSnapshot } from "../../snapshot.types";
import type { Translate } from "../translate";

export function translatorFor(
  locale: "en" | "pl",
  namespace: "modules" | "slots",
): Translate {
  const create = createTranslator as unknown as (options: object) => Translate;
  return create({
    locale,
    messages: messagesForLocale(locale),
    namespace,
    onError: (error: Error) => {
      throw error;
    },
  });
}

export function moduleSnapshot(
  overrides: Partial<ModuleSnapshot> = {},
): ModuleSnapshot {
  return {
    key: "uploads",
    version: "1.2.3",
    requiresCore: ">=0.61.0",
    compatible: true,
    enabled: true,
    public: false,
    access: "roles",
    routePrefixes: ["/uploads"],
    navIds: [],
    commands: ["uploads.delete"],
    events: ["uploads.deleted"],
    subscribes: [],
    slots: [],
    permissions: [
      { key: "uploads.manage", defaultRoles: ["owner"], grantedBy: [] },
    ],
    env: [],
    ...overrides,
  };
}

export function devtoolsSnapshot(
  overrides: Partial<DevtoolsSnapshot> = {},
): DevtoolsSnapshot {
  return {
    schemaVersion: 2,
    core: { version: "0.61.4", gatoFormat: 14 },
    target: { targetEnv: "local", nodeEnv: "development" },
    flags: {
      MULTI_ORG: false,
      AUTH_PUBLIC_SIGNUP: false,
      ADMIN_IMPERSONATION: false,
    },
    providers: {
      mail: "console",
      storage: "local",
      redis: false,
      database: true,
    },
    modules: [moduleSnapshot()],
    organizationRoles: [],
    hints: [],
    ...overrides,
  };
}
