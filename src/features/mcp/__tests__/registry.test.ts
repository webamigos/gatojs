import type { BetterAuthPlugin } from "better-auth";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { clearProjectEnv } from "@/test/project-env";
import { withProjectModulesDisabled } from "@/test/project-modules";

const { config } = vi.hoisted(() => ({
  config: { modules: {} as Record<string, { enabled: boolean }> },
}));

vi.mock("@/gato.config", () => ({ default: config }));

type Endpoint = {
  path?: string;
  options?: { metadata?: { SERVER_ONLY?: boolean } };
};

async function loadRegistry(input: {
  appUrl: string | undefined;
  enabled?: boolean;
}) {
  clearProjectEnv();
  vi.stubEnv("APP_URL", input.appUrl);
  vi.stubEnv("DATABASE_URL", "postgresql://u:p@localhost:5432/wa");
  vi.stubEnv("BETTER_AUTH_SECRET", "s".repeat(32));
  vi.stubEnv("EMAIL_FROM", "Gato Project <noreply@example.com>");
  vi.stubEnv("SMTP_URL", "smtp://127.0.0.1:1025");
  vi.stubEnv("API_KEY_PEPPER", "p".repeat(32));
  vi.stubEnv("ENCRYPTION_MASTER_KEY", "1f".repeat(32));
  vi.stubEnv("REDIS_URL", "redis://localhost:6390");
  vi.stubEnv("STORAGE_PROVIDER", "local");
  Object.assign(
    config,
    withProjectModulesDisabled({
      default: {
        modules: input.enabled === false ? { mcp: { enabled: false } } : {},
      },
    }).default,
  );
  vi.resetModules();
  return import("@/server-registry.generated");
}

function mcpPluginsOf(registry: {
  authPlugins: readonly unknown[];
}): BetterAuthPlugin[] {
  return registry.authPlugins as BetterAuthPlugin[];
}

function optionsOf(plugins: BetterAuthPlugin[], id: string) {
  return plugins.find((plugin) => plugin.id === id)?.options as
    Record<string, unknown> | undefined;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the auth plugins the mcp module registers", () => {
  it("come as jwt, then the authorization server, then the guard", async () => {
    const plugins = mcpPluginsOf(
      await loadRegistry({ appUrl: "https://app.example.com" }),
    );

    expect(plugins.map(({ id }) => id)).toEqual([
      "jwt",
      "oauth-provider",
      "gato-mcp-guard",
    ]);
  });

  it.each(["https://app.example.com", "https://app.example.com/"])(
    "protect one resource without a trailing slash for APP_URL %s",
    async (appUrl) => {
      const plugins = mcpPluginsOf(await loadRegistry({ appUrl }));

      expect(optionsOf(plugins, "oauth-provider")).toMatchObject({
        loginPage: "/sign-in",
        consentPage: "/oauth/consent",
        postLogin: { page: "/oauth/organization" },
        scopes: ["mcp:read", "offline_access"],
        grantTypes: ["authorization_code", "refresh_token"],
        refreshTokenReuseInterval: 0,
        resourceSeedMode: "merge",
        clientRegistrationDefaultResources: ["https://app.example.com/api/mcp"],
        resources: [
          {
            identifier: "https://app.example.com/api/mcp",
            allowedScopes: ["mcp:read", "offline_access"],
            accessTokenTtl: 900,
          },
        ],
      });
    },
  );

  it("expose only the reviewed endpoints of the libraries over HTTP", async () => {
    const plugins = mcpPluginsOf(
      await loadRegistry({ appUrl: "https://app.example.com" }),
    );
    const paths = plugins
      .flatMap(({ endpoints }) => Object.values(endpoints ?? {}) as Endpoint[])
      .filter(({ options }) => options?.metadata?.SERVER_ONLY !== true)
      .flatMap(({ path }) => (path === undefined ? [] : [path]));

    expect(paths.sort()).toEqual([
      "/jwks",
      "/oauth2/authorize",
      "/oauth2/client/rotate-keys",
      "/oauth2/client/rotate-secret",
      "/oauth2/consent",
      "/oauth2/continue",
      "/oauth2/create-client",
      "/oauth2/delete-client",
      "/oauth2/delete-consent",
      "/oauth2/end-session",
      "/oauth2/end-session/confirm",
      "/oauth2/get-client",
      "/oauth2/get-clients",
      "/oauth2/get-consent",
      "/oauth2/get-consents",
      "/oauth2/introspect",
      "/oauth2/public-client",
      "/oauth2/public-client-prelogin",
      "/oauth2/register",
      "/oauth2/revoke",
      "/oauth2/token",
      "/oauth2/update-client",
      "/oauth2/update-consent",
      "/oauth2/userinfo",
      "/token",
    ]);
  });
});

describe("an APP_URL the module cannot use", () => {
  it("fails the start with an error that names APP_URL", async () => {
    const { env } = await loadRegistry({ appUrl: "http://example.com" });

    expect(() => env.APP_URL).toThrow(/APP_URL/);
  });

  it("changes nothing when the module is disabled", async () => {
    const registry = await loadRegistry({
      appUrl: "http://example.com",
      enabled: false,
    });

    expect(registry.env.APP_URL).toBe("http://example.com");
    expect(registry.authPlugins).toEqual([]);
  });

  it("does not break an import without any environment", async () => {
    await expect(loadRegistry({ appUrl: undefined })).resolves.toHaveProperty(
      "authPlugins",
    );
  });
});

describe("the mcp module in the registry", () => {
  it("lets every role connect an app by default, and adds a command and no page", async () => {
    const { modules } = await loadRegistry({
      appUrl: "https://app.example.com",
    });

    expect(modules.find(({ key }) => key === "mcp")).toEqual({
      key: "mcp",
      nav: [],
      routePrefixes: [],
      permissions: {
        "mcp.connect": {
          defaultRoles: ["owner", "admin", "member"],
          labelKey: "permission-connect",
        },
      },
      commands: ["mcp.disconnect"],
      auditActions: [
        { action: expect.any(String), labelKey: expect.any(String) },
        { action: expect.any(String), labelKey: expect.any(String) },
      ],
    });
  });

  it.each(["en", "pl"] as const)(
    "names both of its audit actions in %s",
    async (locale) => {
      const { modules, moduleMessages } = await loadRegistry({
        appUrl: "https://app.example.com",
      });
      const declared: readonly ModuleDef[] = modules;
      const actions =
        declared.find(({ key }) => key === "mcp")?.auditActions ?? [];
      const messages = (await moduleMessages[locale]
        .find(({ key }) => key === "mcp")
        ?.load()) as Record<string, unknown>;

      expect(actions).toHaveLength(2);
      expect(actions.map(({ labelKey }) => messages[labelKey])).toEqual([
        expect.stringMatching(/\S/),
        expect.stringMatching(/\S/),
      ]);
    },
  );

  it.each([
    ["en", "Connect AI apps"],
    ["pl", "Łączenie aplikacji AI"],
  ] as const)("names the permission in %s", async (locale, label) => {
    const { moduleMessages } = await loadRegistry({
      appUrl: "https://app.example.com",
    });
    const messages = await moduleMessages[locale]
      .find(({ key }) => key === "mcp")
      ?.load();

    expect(messages).toMatchObject({ "permission-connect": label });
  });

  it("adds the signed query of a page to sign-in through one client plugin", async () => {
    const { authClientPlugins } = await import("@/modules.client.generated");

    expect(
      (authClientPlugins as readonly { id: string }[]).map(({ id }) => id),
    ).toEqual(["oauth-provider-client"]);
  });
});
