import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: {
    modules: {
      "api-keys": { enabled: false },
      "audit-logs": { enabled: false },
    },
  },
}));

const repoRoot = path.resolve(import.meta.dirname, "../../../../..");
const hasGatoModules = fs.existsSync(path.join(repoRoot, "gato/modules"));
const hasOptionalModules = [
  "api-keys",
  "audit-logs",
  "encryption",
  "jobs",
  "legal",
  "uploads",
  "webhooks",
].every((key) =>
  fs.existsSync(path.join(repoRoot, "src/features", key, "module.ts")),
);

describe.skipIf(!hasGatoModules || !hasOptionalModules)(
  "generated registries with api-keys and audit-logs disabled in the config",
  () => {
    it("modules has neither api-keys nor audit-logs", async () => {
      const { modules } = await import("@/modules.generated");
      expect(modules.map((moduleDef) => moduleDef.key)).toEqual([
        "account",
        "auth",
        "dashboard",
        "devtools",
        "organizations",
        "users",
        "encryption",
        "jobs",
        "legal",
        "mail-resend",
        "mail-ses",
        "storage",
        "uploads",
        "webhooks",
      ]);
    });

    it("clientModules has neither api-keys nor audit-logs", async () => {
      const { clientModules } = await import("@/modules.client.generated");
      expect(clientModules.map((moduleDef) => moduleDef.key)).toEqual([
        "account",
        "auth",
        "dashboard",
        "devtools",
        "organizations",
        "users",
        "encryption",
        "jobs",
        "legal",
        "mail-resend",
        "mail-ses",
        "storage",
        "uploads",
        "webhooks",
      ]);
    });

    it("moduleMessages has no api-keys or audit-logs loader in pl and en", async () => {
      const { moduleMessages } = await import("@/modules.generated");
      const expected = [
        "account",
        "auth",
        "dashboard",
        "devtools",
        "organizations",
        "users",
        "jobs",
        "legal",
        "uploads",
        "webhooks",
      ];
      expect(moduleMessages.pl.map((loader) => loader.key)).toEqual(expected);
      expect(moduleMessages.en.map((loader) => loader.key)).toEqual(expected);
    });

    it("authPlugins and auditSinks are empty", async () => {
      const { authPlugins, auditSinks } = await import("@/modules.generated");
      expect(authPlugins).toEqual([]);
      expect(auditSinks).toEqual([]);
    });

    it("moduleEnvSchemas holds only the devtools, encryption, jobs, mail-resend, mail-ses and storage schemas", async () => {
      const { moduleEnvSchemas } = await import("@/modules.generated");
      const { envSchema: devtoolsEnvSchema } = await vi.importActual<{
        envSchema: unknown;
      }>("@/features/devtools/env");
      const { envSchema: encryptionEnvSchema } = await vi.importActual<{
        envSchema: unknown;
      }>("@/features/encryption/env");
      const { envSchema: jobsEnvSchema } = await vi.importActual<{
        envSchema: unknown;
      }>("@/features/jobs/env");
      const { envSchema: mailResendEnvSchema } = await vi.importActual<{
        envSchema: unknown;
      }>("@/features/mail-resend/env");
      const { envSchema: mailSesEnvSchema } = await vi.importActual<{
        envSchema: unknown;
      }>("@/features/mail-ses/env");
      const { envSchema: storageEnvSchema } = await vi.importActual<{
        envSchema: unknown;
      }>("@/features/storage/env");
      expect(moduleEnvSchemas).toHaveLength(6);
      expect(moduleEnvSchemas[0]).toBe(devtoolsEnvSchema);
      expect(moduleEnvSchemas[1]).toBe(encryptionEnvSchema);
      expect(moduleEnvSchemas[2]).toBe(jobsEnvSchema);
      expect(moduleEnvSchemas[3]).toBe(mailResendEnvSchema);
      expect(moduleEnvSchemas[4]).toBe(mailSesEnvSchema);
      expect(moduleEnvSchemas[5]).toBe(storageEnvSchema);
    });

    it("moduleSubscribers has no entry of a disabled module", async () => {
      const { moduleSubscribers } = await import("@/modules.generated");
      expect(
        moduleSubscribers.map((entry: { module: string }) => entry.module),
      ).not.toContain("audit-logs");
      expect(
        moduleSubscribers.map((entry: { module: string }) => entry.module),
      ).not.toContain("api-keys");
    });

    it("moduleSlots constructs and has no contribution of a disabled module", async () => {
      const { moduleSlots } = await import("@/modules.generated");
      expect(Array.isArray(moduleSlots)).toBe(true);
      const owners = moduleSlots.map(
        (entry: { module: string }) => entry.module,
      );
      expect(owners).not.toContain("api-keys");
      expect(owners).not.toContain("audit-logs");
    });

    it("moduleCommandHooks constructs and has no hook of a disabled module", async () => {
      const { moduleCommandHooks } = await import("@/modules.generated");
      expect(Array.isArray(moduleCommandHooks)).toBe(true);
      const owners = moduleCommandHooks.map(
        (entry: { module: string }) => entry.module,
      );
      expect(owners).not.toContain("api-keys");
      expect(owners).not.toContain("audit-logs");
    });

    it("clientModuleSlots constructs and has no contribution of a disabled module", async () => {
      const { clientModuleSlots } = await import("@/modules.client.generated");
      expect(Array.isArray(clientModuleSlots)).toBe(true);
      const owners = clientModuleSlots.map(
        (entry: { module: string }) => entry.module,
      );
      expect(owners).not.toContain("api-keys");
      expect(owners).not.toContain("audit-logs");
    });

    it("authClientPlugins is empty", async () => {
      const { authClientPlugins } = await import("@/modules.client.generated");
      expect(authClientPlugins).toEqual([]);
    });

    it("gatoBranding is an empty object for a config without branding", async () => {
      const { gatoBranding } = await import("@/modules.client.generated");
      expect(gatoBranding).toEqual({});
    });
  },
);
