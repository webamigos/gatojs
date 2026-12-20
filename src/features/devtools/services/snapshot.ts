import { readFileSync } from "node:fs";
import path from "node:path";
import {
  CORE_ENV_NAMES,
  type MailTransportDescriptor,
  resolveMailConfig,
  resolveTargetEnv,
} from "@gatojs/env";
import { moduleSlots } from "@/modules.generated";
import { modules } from "@/modules.data.generated";
import {
  gatoConfig,
  mailTransportDescriptors,
  moduleEvents,
  moduleSubscribers,
} from "@/server-registry.generated";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import type {
  DevtoolsSnapshot,
  ModuleAccess,
  ModuleSnapshot,
  OrganizationRoleSnapshot,
  SnapshotHint,
  SnapshotInput,
  SnapshotState,
} from "../contracts/snapshot.types";
import { satisfiesCoreRange } from "./core-range";

type Env = Record<string, string | undefined>;

function valueOf(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === "" ? undefined : value;
}

function isPresent(env: Env, name: string): boolean {
  return valueOf(env, name) !== undefined;
}

function isTrue(env: Env, name: string): boolean {
  return valueOf(env, name)?.toLowerCase() === "true";
}

function mailProvider(
  env: Env,
  mailTransports: readonly MailTransportDescriptor[],
): string {
  try {
    const config = resolveMailConfig(
      {
        MAIL_PROVIDER: valueOf(env, "MAIL_PROVIDER")?.toLowerCase(),
        SMTP_URL: valueOf(env, "SMTP_URL"),
        SMTP_HOST: valueOf(env, "SMTP_HOST"),
        SMTP_PORT: 0,
        SMTP_SECURE: false,
        ...Object.fromEntries(
          mailTransports.flatMap(({ detectFrom }) =>
            detectFrom === undefined
              ? []
              : [[detectFrom, valueOf(env, detectFrom)]],
          ),
        ),
      } as Parameters<typeof resolveMailConfig>[0],
      { mailTransports },
    );
    if (config.provider !== "transport") {
      return config.provider;
    }
    const installed = mailTransports.some(
      ({ id, enabled }) => id === config.id && enabled,
    );
    return installed ? config.id : "misconfigured";
  } catch {
    return "misconfigured";
  }
}

function storageProvider(env: Env): string {
  const provider = valueOf(env, "STORAGE_PROVIDER")?.toLowerCase();
  if (provider === undefined || provider === "local") {
    return "local";
  }
  return provider === "s3" ? "s3" : "unknown";
}

function accessOf(moduleDef: ModuleDef): ModuleAccess {
  if (moduleDef.public === true) {
    return "public";
  }
  if (moduleDef.adminOnly === true) {
    return "admin-only";
  }
  return moduleDef.roles === undefined ? "all-members" : "roles";
}

function organizationRoles(input: SnapshotInput): OrganizationRoleSnapshot[] {
  return Object.entries(input.gatoConfig.organizationRoles ?? {}).map(
    ([name, declaration]) => ({
      name,
      base: declaration.base,
      permissions: [...declaration.permissions],
      ownerOnly: declaration.ownerOnly === true,
    }),
  );
}

function rolesDeclaring(input: SnapshotInput, permission: string): string[] {
  return organizationRoles(input)
    .filter((role) => role.permissions.includes(permission))
    .map((role) => role.name);
}

function moduleSnapshot(
  moduleDef: ModuleDef,
  input: SnapshotInput,
): ModuleSnapshot {
  const { key } = moduleDef;
  const installed = input.state.modules[key];
  const isProject = key in input.state.projectModules;
  const coreVersion = input.state.modules.core.version;
  const requiresCore = installed?.manifest.requiresCore ?? null;
  const envNames =
    installed === undefined
      ? input.coreEnvNames
      : installed.manifest.env.map((entry) => entry.name);
  let version: string | null = coreVersion;
  if (installed !== undefined) {
    version = installed.version;
  } else if (isProject) {
    version = null;
  }
  return {
    key,
    version,
    requiresCore,
    compatible:
      requiresCore === null || satisfiesCoreRange(coreVersion, requiresCore),
    enabled: input.gatoConfig.modules?.[key]?.enabled !== false,
    public: moduleDef.public === true,
    access: accessOf(moduleDef),
    routePrefixes: [...moduleDef.routePrefixes],
    navIds: moduleDef.nav.flatMap((item) =>
      item.id === undefined ? [] : [item.id],
    ),
    commands: [...(moduleDef.commands ?? [])],
    events: input.events
      .filter((entry) => entry.module === key)
      .flatMap((entry) => Object.keys(entry.value)),
    subscribes: input.subscribers
      .filter((entry) => entry.module === key)
      .flatMap((entry) =>
        Object.entries(entry.value).flatMap(([event, subscribers]) =>
          [subscribers ?? []].flat().map(({ id }) => ({ event, id })),
        ),
      ),
    slots: input.slotContributions
      .filter((entry) => entry.module === key)
      .map(({ slot, id, priority }) => ({ slot, id, priority })),
    permissions: Object.entries(moduleDef.permissions ?? {}).map(
      ([permission, definition]) => ({
        key: permission,
        defaultRoles: [...definition.defaultRoles],
        grantedBy: rolesDeclaring(input, permission),
      }),
    ),
    env: envNames.map((name) => ({
      name,
      present: isPresent(input.processEnv, name),
    })),
  };
}

function samePriorityHints(input: SnapshotInput): SnapshotHint[] {
  const groups = new Map<
    string,
    { slot: string; priority: number; ids: string[] }
  >();
  for (const { slot, priority, id } of input.slotContributions) {
    const groupKey = `${slot}\u0000${priority}`;
    const group = groups.get(groupKey) ?? { slot, priority, ids: [] };
    group.ids.push(id);
    groups.set(groupKey, group);
  }
  return [...groups.values()]
    .filter((group) => group.ids.length > 1)
    .map((group) => ({
      kind: "same-priority-contribution",
      slot: group.slot,
      priority: group.priority,
      ids: group.ids.sort(),
    }));
}

function coreTooOldHints(
  snapshots: readonly ModuleSnapshot[],
  core: string,
): SnapshotHint[] {
  return snapshots.flatMap(({ key, requiresCore }) =>
    requiresCore !== null && !satisfiesCoreRange(core, requiresCore)
      ? [{ kind: "core-too-old" as const, module: key, requiresCore, core }]
      : [],
  );
}

export function buildSnapshot(input: SnapshotInput): DevtoolsSnapshot {
  const env = input.processEnv;
  const core = input.state.modules.core.version;
  const snapshots = input.modules.map((moduleDef) =>
    moduleSnapshot(moduleDef, input),
  );
  return {
    schemaVersion: 2,
    core: { version: core, gatoFormat: input.state.gatoFormat },
    target: {
      targetEnv: resolveTargetEnv(env),
      nodeEnv: env.NODE_ENV ?? "development",
    },
    flags: {
      MULTI_ORG: isTrue(env, "MULTI_ORG"),
      AUTH_PUBLIC_SIGNUP: isTrue(env, "AUTH_PUBLIC_SIGNUP"),
      ADMIN_IMPERSONATION: isTrue(env, "ADMIN_IMPERSONATION"),
    },
    providers: {
      mail: mailProvider(env, input.mailTransports),
      storage: storageProvider(env),
      redis: isPresent(env, "REDIS_URL"),
      database: isPresent(env, "DATABASE_URL"),
    },
    modules: snapshots,
    organizationRoles: organizationRoles(input),
    hints: [...coreTooOldHints(snapshots, core), ...samePriorityHints(input)],
  };
}

function readState(): SnapshotState {
  return JSON.parse(
    readFileSync(path.join(process.cwd(), ".gato/state.json"), "utf8"),
  ) as SnapshotState;
}

export function readSnapshot(): DevtoolsSnapshot {
  return buildSnapshot({
    modules,
    gatoConfig,
    state: readState(),
    coreEnvNames: CORE_ENV_NAMES,
    events: moduleEvents,
    subscribers: moduleSubscribers,
    slotContributions: moduleSlots,
    mailTransports: mailTransportDescriptors,
    processEnv: process.env,
  });
}
