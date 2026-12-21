import { createEnv } from "@gatojs/env";
import type { DomainEvent } from "@/shared/lib/events";
import accountModule from "@/features/account/module";
import authModule from "@/features/auth/module";
import dashboardModule from "@/features/dashboard/module";
import devtoolsModule from "@/features/devtools/module";
import organizationsModule from "@/features/organizations/module";
import usersModule from "@/features/users/module";
import {
  applyGatoConfig,
  type GatoConfig,
} from "@/shared/lib/modules/gato-config";
import { uploadsFixtureModule } from "@/test/fixtures/uploads-module";

export const receivedEvents: DomainEvent[] = [];

const ROLE_EVENTS = [
  "organizations.member-added",
  "organizations.member-role-changed",
  "users.invited",
] as const;

export function roleAssignmentServerRegistry(gatoConfig: GatoConfig) {
  const realEnv = createEnv([]);
  const record = (event: DomainEvent) => {
    receivedEvents.push(event);
  };
  return {
    signupFieldDefinitions: [],
    signupHandlers: [],
    moduleMailTransports: [],
    mailTransportDescriptors: [],
    gatoConfig,
    env: new Proxy(
      {},
      {
        get: (_target, key) =>
          key === "MULTI_ORG" ? true : Reflect.get(realEnv, key),
      },
    ),
    authPlugins: [],
    auditSinks: [],
    moduleEvents: [],
    moduleSubscribers: [
      {
        module: "probe",
        value: Object.fromEntries(
          ROLE_EVENTS.map((name) => [
            name,
            { id: `probe.${name}`, run: record },
          ]),
        ),
      },
    ],
  };
}

export function roleAssignmentModules(gatoConfig: GatoConfig) {
  return applyGatoConfig(
    [
      accountModule,
      authModule,
      dashboardModule,
      devtoolsModule,
      organizationsModule,
      usersModule,
      uploadsFixtureModule,
    ],
    gatoConfig,
  );
}
