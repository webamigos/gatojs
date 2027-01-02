import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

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
function isInstalled(key: string): boolean {
  return fs.existsSync(path.join(repoRoot, "src/features", key, "module.ts"));
}

const hasOptionalModules = [
  "api-keys",
  "audit-logs",
  "encryption",
  "jobs",
  "legal",
  "mcp",
  "uploads",
].every(isInstalled);
const chartsWhenInstalled = isInstalled("charts") ? ["charts"] : [];
const featureFlagsWhenInstalled = isInstalled("feature-flags")
  ? ["feature-flags"]
  : [];
const featureFlagsWithMessages = fs.existsSync(
  path.join(repoRoot, "src/features/feature-flags/i18n/en.json"),
)
  ? ["feature-flags"]
  : [];
const listExportWhenInstalled = isInstalled("list-export")
  ? ["list-export"]
  : [];
const numberingWhenInstalled = isInstalled("numbering") ? ["numbering"] : [];
const shareLinksWhenInstalled = isInstalled("share-links")
  ? ["share-links"]
  : [];
const contactsWhenInstalled = isInstalled("contacts") ? ["contacts"] : [];
const inquiriesWhenInstalled = isInstalled("inquiries") ? ["inquiries"] : [];
const catalogWhenInstalled = isInstalled("catalog") ? ["catalog"] : [];
const quotesWhenInstalled = isInstalled("quotes") ? ["quotes"] : [];
const webhooksWhenInstalled = isInstalled("webhooks") ? ["webhooks"] : [];
const workflowsWhenInstalled = isInstalled("workflows") ? ["workflows"] : [];

afterEach(() => {
  vi.unstubAllEnvs();
});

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
        ...catalogWhenInstalled,
        ...chartsWhenInstalled,
        ...contactsWhenInstalled,
        "encryption",
        ...featureFlagsWhenInstalled,
        ...inquiriesWhenInstalled,
        "jobs",
        "legal",
        ...listExportWhenInstalled,
        "mail-resend",
        "mail-ses",
        "mcp",
        ...numberingWhenInstalled,
        ...quotesWhenInstalled,
        ...shareLinksWhenInstalled,
        "storage",
        "uploads",
        ...webhooksWhenInstalled,
        ...workflowsWhenInstalled,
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
        ...catalogWhenInstalled,
        ...chartsWhenInstalled,
        ...contactsWhenInstalled,
        "encryption",
        ...featureFlagsWhenInstalled,
        ...inquiriesWhenInstalled,
        "jobs",
        "legal",
        ...listExportWhenInstalled,
        "mail-resend",
        "mail-ses",
        "mcp",
        ...numberingWhenInstalled,
        ...quotesWhenInstalled,
        ...shareLinksWhenInstalled,
        "storage",
        "uploads",
        ...webhooksWhenInstalled,
        ...workflowsWhenInstalled,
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
        ...catalogWhenInstalled,
        ...chartsWhenInstalled,
        ...contactsWhenInstalled,
        ...featureFlagsWithMessages,
        ...inquiriesWhenInstalled,
        "jobs",
        "legal",
        ...listExportWhenInstalled,
        "mcp",
        ...numberingWhenInstalled,
        ...quotesWhenInstalled,
        ...shareLinksWhenInstalled,
        "uploads",
        ...webhooksWhenInstalled,
        ...workflowsWhenInstalled,
      ];
      expect(moduleMessages.pl.map((loader) => loader.key)).toEqual(expected);
      expect(moduleMessages.en.map((loader) => loader.key)).toEqual(expected);
    });

    it("auditSinks is empty without audit-logs", async () => {
      const { auditSinks } = await import("@/modules.generated");
      expect(auditSinks).toEqual([]);
    });

    it("authPlugins holds the plugins of mcp and of no other module", async () => {
      vi.stubEnv("APP_URL", "https://app.example.com");
      vi.resetModules();
      const { authPlugins } = await import("@/modules.generated");
      expect(
        (authPlugins as readonly { id: string }[]).map(({ id }) => id),
      ).toEqual(["jwt", "oauth-provider", "gato-mcp-guard"]);
    });

    it("authPlugins is empty while APP_URL is not set, as in a build", async () => {
      vi.stubEnv("APP_URL", undefined);
      vi.resetModules();
      const { authPlugins } = await import("@/modules.generated");
      expect(authPlugins).toEqual([]);
    });

    it("moduleEnvSchemas holds the schemas of the enabled modules in order and not the one of api-keys", async () => {
      const { moduleEnvSchemas } = await import("@/modules.generated");
      const schemaOf = async (key: string): Promise<unknown> =>
        (await vi.importActual<{ envSchema: unknown }>(`@/features/${key}/env`))
          .envSchema;
      const enabled = [
        await schemaOf("devtools"),
        await schemaOf("encryption"),
        await schemaOf("jobs"),
        await schemaOf("mail-resend"),
        await schemaOf("mail-ses"),
        await schemaOf("mcp"),
        await schemaOf("storage"),
      ];
      const registered: readonly unknown[] = moduleEnvSchemas;

      expect(enabled.map((schema) => registered.indexOf(schema))).toEqual([
        0, 1, 2, 3, 4, 5, 6,
      ]);
      expect(registered).not.toContain(await schemaOf("api-keys"));
      expect(registered).toHaveLength(7 + webhooksWhenInstalled.length);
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

    it("authClientPlugins holds the plugin of mcp and of no other module", async () => {
      const { authClientPlugins } = await import("@/modules.client.generated");
      expect(
        (authClientPlugins as readonly { id: string }[]).map(({ id }) => id),
      ).toEqual(["oauth-provider-client"]);
    });

    it("gatoBranding is an empty object for a config without branding", async () => {
      const { gatoBranding } = await import("@/modules.client.generated");
      expect(gatoBranding).toEqual({});
    });
  },
);
