import type { MailTransportDescriptor } from "@gatojs/env";
import type { GatoConfig } from "@/shared/lib/modules/gato-config";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

export type ModuleAccess = "public" | "admin-only" | "roles" | "all-members";

export interface ModuleSnapshot {
  key: string;
  version: string | null;
  requiresCore: string | null;
  compatible: boolean;
  enabled: boolean;
  public: boolean;
  access: ModuleAccess;
  routePrefixes: string[];
  navIds: string[];
  commands: string[];
  events: string[];
  subscribes: { event: string; id: string }[];
  slots: SlotSnapshot[];
  permissions: { key: string; defaultRoles: string[]; grantedBy: string[] }[];
  env: { name: string; present: boolean }[];
}

export interface SlotSnapshot {
  slot: string;
  id: string;
  priority: number;
}

export interface OrganizationRoleSnapshot {
  name: string;
  base: string;
  permissions: string[];
  ownerOnly: boolean;
}

export type SnapshotHint =
  | {
      kind: "same-priority-contribution";
      slot: string;
      priority: number;
      ids: string[];
    }
  | {
      kind: "core-too-old";
      module: string;
      requiresCore: string;
      core: string;
    };

export interface DevtoolsSnapshot {
  schemaVersion: 2;
  core: { version: string; gatoFormat: number };
  target: { targetEnv: string; nodeEnv: string };
  flags: {
    MULTI_ORG: boolean;
    AUTH_PUBLIC_SIGNUP: boolean;
    ADMIN_IMPERSONATION: boolean;
  };
  providers: {
    mail: string;
    storage: string;
    redis: boolean;
    database: boolean;
  };
  modules: ModuleSnapshot[];
  organizationRoles: OrganizationRoleSnapshot[];
  hints: SnapshotHint[];
}

export interface SnapshotManifest {
  name: string;
  requiresCore?: string;
}

export interface InstalledManifest extends SnapshotManifest {
  env: readonly { name: string }[];
}

export interface SnapshotState {
  gatoFormat: number;
  modules: Record<string, { version: string; manifest: InstalledManifest }>;
  projectModules: Record<string, { manifest: SnapshotManifest }>;
}

export interface SnapshotInput {
  modules: readonly ModuleDef[];
  gatoConfig: GatoConfig;
  state: SnapshotState;
  coreEnvNames: readonly string[];
  events: readonly { module: string; value: object }[];
  subscribers: readonly {
    module: string;
    value: Record<
      string,
      { id: string } | readonly { id: string }[] | undefined
    >;
  }[];
  slotContributions: readonly (SlotSnapshot & { module: string })[];
  mailTransports: readonly MailTransportDescriptor[];
  processEnv: Record<string, string | undefined>;
}
