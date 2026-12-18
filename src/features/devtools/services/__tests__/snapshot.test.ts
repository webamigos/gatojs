// @vitest-environment node
import { test as fcTest } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { buildSnapshot } from "../snapshot";
import { credentialUrl } from "./credential-url";

type SnapshotInput = Parameters<typeof buildSnapshot>[0];

const uploadsDef: ModuleDef = {
  key: "uploads",
  nav: [
    { id: "uploads-nav", href: "/uploads", labelKey: "n", icon: "i", order: 1 },
  ],
  routePrefixes: ["/uploads"],
  commands: ["uploads.delete", "uploads.create"],
  permissions: {
    "uploads.delete-others": {
      defaultRoles: ["owner", "admin"],
      labelKey: "l",
    },
  },
};

function input(overrides: Partial<SnapshotInput> = {}): SnapshotInput {
  return {
    modules: [
      { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
      uploadsDef,
    ],
    gatoConfig: {},
    state: {
      gatoFormat: 7,
      modules: {
        core: {
          version: "0.61.4",
          manifest: { name: "core", env: [] },
        },
        uploads: {
          version: "0.9.1",
          manifest: {
            name: "uploads",
            requiresCore: ">=0.61.0",
            env: [{ name: "STORAGE_PROVIDER" }, { name: "API_KEY_PEPPER" }],
          },
        },
      },
      projectModules: {},
    },
    coreEnvNames: ["AUTH_SECRET"],
    events: [{ module: "uploads", value: { "uploads.deleted": {} } }],
    subscribers: [
      {
        module: "dashboard",
        value: { "uploads.deleted": { id: "dashboard.refresh" } },
      },
    ],
    slotContributions: [],
    mailTransports: [],
    processEnv: {
      NODE_ENV: "development",
      TARGET_ENV: "local",
      DATABASE_URL: credentialUrl(
        "postgresql",
        "u",
        "dbpass",
        "dbhost:5432/app",
      ),
    },
    ...overrides,
  } as SnapshotInput;
}

const resendDescriptor = {
  id: "resend",
  module: "mail-resend",
  enabled: true,
  detectFrom: "RESEND_API_KEY",
};

const sesDescriptor = { id: "ses", module: "mail-ses", enabled: true };

function withEnv(
  processEnv: Record<string, string | undefined>,
  mailTransports: SnapshotInput["mailTransports"] = [],
) {
  return input({
    mailTransports,
    processEnv: {
      NODE_ENV: "development",
      TARGET_ENV: "local",
      DATABASE_URL: credentialUrl(
        "postgresql",
        "u",
        "dbpass",
        "dbhost:5432/app",
      ),
      ...processEnv,
    },
  });
}

function moduleOf(snapshot: ReturnType<typeof buildSnapshot>, key: string) {
  return snapshot.modules.find((entry) => entry.key === key);
}

describe("buildSnapshot modules", () => {
  it("has schemaVersion 2", () => {
    expect(buildSnapshot(input()).schemaVersion).toBe(2);
  });

  it("lists commands, events, nav ids, subscriptions and permissions of a module", () => {
    const uploads = moduleOf(buildSnapshot(input()), "uploads");
    expect(uploads).toMatchObject({
      key: "uploads",
      version: "0.9.1",
      enabled: true,
      routePrefixes: ["/uploads"],
      navIds: ["uploads-nav"],
      commands: ["uploads.delete", "uploads.create"],
      events: ["uploads.deleted"],
      permissions: [
        { key: "uploads.delete-others", defaultRoles: ["owner", "admin"] },
      ],
    });
  });

  it("lists the subscriptions of the module that subscribes", () => {
    const snapshot = buildSnapshot(input());
    expect(moduleOf(snapshot, "dashboard")?.subscribes).toEqual([
      { event: "uploads.deleted", id: "dashboard.refresh" },
    ]);
    expect(moduleOf(snapshot, "uploads")?.subscribes).toEqual([]);
  });

  it("takes the version of a module without its own entry from the core", () => {
    expect(moduleOf(buildSnapshot(input()), "dashboard")?.version).toBe(
      "0.61.4",
    );
  });

  it("gives a project module version null", () => {
    const snapshot = buildSnapshot(
      input({
        modules: [
          { key: "dashboard", nav: [], routePrefixes: [] },
          { key: "billing", nav: [], routePrefixes: ["/billing"] },
        ],
        state: {
          ...input().state,
          projectModules: { billing: { manifest: { name: "billing" } } },
        },
      }),
    );
    expect(moduleOf(snapshot, "billing")?.version).toBeNull();
    expect(moduleOf(snapshot, "billing")?.requiresCore).toBeNull();
    expect(moduleOf(snapshot, "billing")?.compatible).toBe(true);
  });

  it("marks a module disabled in the config as not enabled and still lists its commands", () => {
    const snapshot = buildSnapshot(
      input({ gatoConfig: { modules: { uploads: { enabled: false } } } }),
    );
    expect(moduleOf(snapshot, "uploads")?.enabled).toBe(false);
    expect(moduleOf(snapshot, "uploads")?.commands).toEqual([
      "uploads.delete",
      "uploads.create",
    ]);
    expect(moduleOf(snapshot, "dashboard")?.enabled).toBe(true);
  });

  it("maps module access to public, admin-only, roles or all-members", () => {
    const snapshot = buildSnapshot(
      input({
        modules: [
          { key: "open", nav: [], routePrefixes: [], public: true },
          { key: "ops", nav: [], routePrefixes: [], adminOnly: true },
          { key: "staff", nav: [], routePrefixes: [], roles: ["owner"] },
          { key: "plain", nav: [], routePrefixes: [] },
        ],
      }),
    );
    expect(moduleOf(snapshot, "open")).toMatchObject({
      public: true,
      access: "public",
    });
    expect(moduleOf(snapshot, "ops")).toMatchObject({
      public: false,
      access: "admin-only",
    });
    expect(moduleOf(snapshot, "staff")?.access).toBe("roles");
    expect(moduleOf(snapshot, "plain")?.access).toBe("all-members");
  });
});

describe("buildSnapshot compatibility", () => {
  it("is compatible when the core satisfies requiresCore", () => {
    const uploads = moduleOf(buildSnapshot(input()), "uploads");
    expect(uploads?.requiresCore).toBe(">=0.61.0");
    expect(uploads?.compatible).toBe(true);
  });

  it("is incompatible with a hint when the core is too old", () => {
    const base = input();
    const snapshot = buildSnapshot(
      input({
        state: {
          ...base.state,
          modules: {
            ...base.state.modules,
            core: { version: "0.60.0", manifest: { name: "core", env: [] } },
          },
        },
      }),
    );
    expect(moduleOf(snapshot, "uploads")?.compatible).toBe(false);
    expect(snapshot.hints).toContainEqual({
      kind: "core-too-old",
      module: "uploads",
      requiresCore: ">=0.61.0",
      core: "0.60.0",
    });
  });

  it("gives no core-too-old hint when every module is compatible", () => {
    expect(
      buildSnapshot(input()).hints.filter(
        (hint) => hint.kind === "core-too-old",
      ),
    ).toEqual([]);
  });

  it("reports the core version and the gatoFormat from the state", () => {
    expect(buildSnapshot(input()).core).toEqual({
      version: "0.61.4",
      gatoFormat: 7,
    });
  });
});

describe("buildSnapshot environment", () => {
  it("reports target and node environment", () => {
    expect(buildSnapshot(input()).target).toEqual({
      targetEnv: "local",
      nodeEnv: "development",
    });
  });

  it("reports flags as booleans", () => {
    const snapshot = buildSnapshot(
      withEnv({
        MULTI_ORG: "true",
        AUTH_PUBLIC_SIGNUP: "false",
        ADMIN_IMPERSONATION: "true",
      }),
    );
    expect(snapshot.flags).toEqual({
      MULTI_ORG: true,
      AUTH_PUBLIC_SIGNUP: false,
      ADMIN_IMPERSONATION: true,
    });
  });

  it("reports console mail, local storage and no redis", () => {
    const snapshot = buildSnapshot(
      withEnv({
        MAIL_PROVIDER: "console",
        STORAGE_PROVIDER: "local",
        REDIS_URL: undefined,
      }),
    );
    expect(snapshot.providers).toEqual({
      mail: "console",
      storage: "local",
      redis: false,
      database: true,
    });
  });

  it("reports redis present without leaking its address or credentials", () => {
    const snapshot = buildSnapshot(
      withEnv({
        REDIS_URL: credentialUrl("redis", "user", "secret", "host:6379"),
        MAIL_PROVIDER: "console",
      }),
    );
    const serialised = JSON.stringify(snapshot);
    expect(snapshot.providers.redis).toBe(true);
    expect(serialised).not.toContain("secret");
    expect(serialised).not.toContain("host");
    expect(serialised).not.toContain("dbpass");
    expect(serialised).not.toContain("dbhost");
  });

  it("does not count a blank REDIS_URL as redis", () => {
    expect(buildSnapshot(withEnv({ REDIS_URL: "" })).providers.redis).toBe(
      false,
    );
  });

  it("does not leak mail credentials or S3 keys", () => {
    const snapshot = buildSnapshot(
      withEnv(
        {
          SMTP_URL: credentialUrl(
            "smtp",
            "mailuser",
            "mailpass",
            "smtp.internal:587",
          ),
          RESEND_API_KEY: "re_abcdef123456",
          S3_SECRET_ACCESS_KEY: "s3-secret-key-value",
          STORAGE_PROVIDER: "s3",
        },
        [resendDescriptor],
      ),
    );
    const serialised = JSON.stringify(snapshot);
    expect(snapshot.providers.storage).toBe("s3");
    expect(serialised).not.toContain("mailpass");
    expect(serialised).not.toContain("smtp.internal");
    expect(serialised).not.toContain("re_abcdef123456");
    expect(serialised).not.toContain("s3-secret-key-value");
  });

  it("resolves mail to smtp when only SMTP_URL is set", () => {
    expect(
      buildSnapshot(
        withEnv({
          MAIL_PROVIDER: undefined,
          SMTP_URL: credentialUrl("smtp", "a", "b", "c:25"),
        }),
      ).providers.mail,
    ).toBe("smtp");
  });

  it("resolves mail to resend when only RESEND_API_KEY is set and mail-resend is enabled", () => {
    expect(
      buildSnapshot(
        withEnv({ MAIL_PROVIDER: undefined, RESEND_API_KEY: "re_x1" }, [
          resendDescriptor,
        ]),
      ).providers.mail,
    ).toBe("resend");
  });

  it("does not resolve mail to resend from RESEND_API_KEY when mail-resend is not installed", () => {
    expect(
      buildSnapshot(
        withEnv({ MAIL_PROVIDER: undefined, RESEND_API_KEY: "re_x1" }),
      ).providers.mail,
    ).toBe("console");
  });

  it("does not resolve mail to resend from RESEND_API_KEY when mail-resend is disabled", () => {
    expect(
      buildSnapshot(
        withEnv({ MAIL_PROVIDER: undefined, RESEND_API_KEY: "re_x1" }, [
          { ...resendDescriptor, enabled: false },
        ]),
      ).providers.mail,
    ).toBe("console");
  });

  it("prefers smtp over resend when both are set and MAIL_PROVIDER is unset", () => {
    expect(
      buildSnapshot(
        withEnv(
          {
            MAIL_PROVIDER: undefined,
            SMTP_URL: credentialUrl("smtp", "a", "b", "c:25"),
            RESEND_API_KEY: "re_x1",
          },
          [resendDescriptor],
        ),
      ).providers.mail,
    ).toBe("smtp");
  });

  it("resolves mail to the chosen module transport", () => {
    expect(
      buildSnapshot(withEnv({ MAIL_PROVIDER: "ses" }, [sesDescriptor]))
        .providers.mail,
    ).toBe("ses");
  });

  it("reports misconfigured for a MAIL_PROVIDER no enabled transport declares", () => {
    expect(
      buildSnapshot(withEnv({ MAIL_PROVIDER: "sess" }, [sesDescriptor]))
        .providers.mail,
    ).toBe("misconfigured");
  });

  it("reports misconfigured for a chosen transport whose module is disabled", () => {
    expect(
      buildSnapshot(
        withEnv({ MAIL_PROVIDER: "ses" }, [
          { ...sesDescriptor, enabled: false },
        ]),
      ).providers.mail,
    ).toBe("misconfigured");
  });

  it("reports misconfigured for a chosen transport that is not installed", () => {
    expect(
      buildSnapshot(withEnv({ MAIL_PROVIDER: "ses" })).providers.mail,
    ).toBe("misconfigured");
  });

  it("reports smtp over a module transport when only SMTP_URL is set", () => {
    expect(
      buildSnapshot(
        withEnv(
          {
            MAIL_PROVIDER: undefined,
            SMTP_URL: credentialUrl("smtp", "a", "b", "c:25"),
          },
          [sesDescriptor, resendDescriptor],
        ),
      ).providers.mail,
    ).toBe("smtp");
  });

  it("never puts the RESEND_API_KEY value into the snapshot", () => {
    const snapshot = buildSnapshot(
      withEnv({ MAIL_PROVIDER: undefined, RESEND_API_KEY: "re_1" }, [
        resendDescriptor,
      ]),
    );

    expect(snapshot.providers.mail).toBe("resend");
    expect(JSON.stringify(snapshot)).not.toContain("re_1");
  });

  it("resolves mail to console when nothing is configured", () => {
    expect(
      buildSnapshot(withEnv({ MAIL_PROVIDER: undefined, SMTP_URL: undefined }))
        .providers.mail,
    ).toBe("console");
  });
});

describe("buildSnapshot env presence", () => {
  it("marks a set variable as present without its value", () => {
    const snapshot = buildSnapshot(withEnv({ API_KEY_PEPPER: "pep" }));
    expect(moduleOf(snapshot, "uploads")?.env).toContainEqual({
      name: "API_KEY_PEPPER",
      present: true,
    });
    expect(JSON.stringify(snapshot)).not.toContain('"pep"');
  });

  it("marks an unset variable as absent", () => {
    expect(
      moduleOf(buildSnapshot(withEnv({ API_KEY_PEPPER: undefined })), "uploads")
        ?.env,
    ).toContainEqual({ name: "API_KEY_PEPPER", present: false });
  });

  it("marks a blank variable as absent", () => {
    expect(
      moduleOf(buildSnapshot(withEnv({ API_KEY_PEPPER: "" })), "uploads")?.env,
    ).toContainEqual({ name: "API_KEY_PEPPER", present: false });
  });

  it("lists the core variable names on a core module", () => {
    expect(
      moduleOf(buildSnapshot(withEnv({ AUTH_SECRET: "x" })), "dashboard")?.env,
    ).toContainEqual({ name: "AUTH_SECRET", present: true });
  });

  fcTest.prop([
    fc.dictionary(
      fc.constantFrom(
        "API_KEY_PEPPER",
        "STORAGE_PROVIDER",
        "AUTH_SECRET",
        "OTHER_SECRET",
        "S3_SECRET_ACCESS_KEY",
      ),
      fc.stringMatching(/^zz~[0-9a-f]{8,16}$/),
    ),
  ])("never serialises an env value of 8 or more characters", (extra) => {
    const snapshot = buildSnapshot(withEnv(extra));
    const serialised = JSON.stringify(snapshot);
    for (const value of Object.values(extra)) {
      expect(serialised).not.toContain(value);
    }
  });
});

describe("buildSnapshot hints", () => {
  const contribution = (
    module: string,
    slot: string,
    id: string,
    priority: number,
  ) => ({
    module,
    slot,
    id,
    priority,
  });

  it("hints two contributions with the same priority in one slot, ids sorted", () => {
    const snapshot = buildSnapshot(
      input({
        slotContributions: [
          contribution("uploads", "app.root", "zeta", 1000),
          contribution("dashboard", "app.root", "alpha", 1000),
        ],
      }),
    );
    expect(snapshot.hints).toContainEqual({
      kind: "same-priority-contribution",
      slot: "app.root",
      priority: 1000,
      ids: ["alpha", "zeta"],
    });
  });

  it("gives no hint for different priorities in one slot", () => {
    const snapshot = buildSnapshot(
      input({
        slotContributions: [
          contribution("uploads", "app.root", "zeta", 1000),
          contribution("dashboard", "app.root", "alpha", 1001),
        ],
      }),
    );
    expect(snapshot.hints).toEqual([]);
  });

  it("gives no hint for the same priority in different slots", () => {
    const snapshot = buildSnapshot(
      input({
        slotContributions: [
          contribution("uploads", "app.root", "zeta", 1000),
          contribution("dashboard", "app.header.actions", "alpha", 1000),
        ],
      }),
    );
    expect(snapshot.hints).toEqual([]);
  });

  it("lists a module's contributions as slots", () => {
    const snapshot = buildSnapshot(
      input({
        slotContributions: [contribution("uploads", "app.root", "zeta", 1000)],
      }),
    );
    expect(moduleOf(snapshot, "uploads")?.slots).toEqual([
      { slot: "app.root", id: "zeta", priority: 1000 },
    ]);
  });
});

describe("buildSnapshot subscriber arrays", () => {
  it("lists every subscriber of an event mapped to an array", () => {
    const snapshot = buildSnapshot(
      input({
        subscribers: [
          {
            module: "dashboard",
            value: {
              "notes.created": [
                { id: "dashboard.first" },
                { id: "dashboard.second" },
              ],
              "notes.deleted": { id: "dashboard.single" },
            },
          },
        ],
      } as Partial<SnapshotInput>),
    );
    expect(moduleOf(snapshot, "dashboard")?.subscribes).toEqual([
      { event: "notes.created", id: "dashboard.first" },
      { event: "notes.created", id: "dashboard.second" },
      { event: "notes.deleted", id: "dashboard.single" },
    ]);
  });

  it("lists nothing for an event mapped to an empty array", () => {
    const snapshot = buildSnapshot(
      input({
        subscribers: [{ module: "dashboard", value: { "notes.created": [] } }],
      } as Partial<SnapshotInput>),
    );
    expect(moduleOf(snapshot, "dashboard")?.subscribes).toEqual([]);
  });

  it("lists no entry for an event mapped to undefined and keeps the others", () => {
    const snapshot = buildSnapshot(
      input({
        subscribers: [
          {
            module: "dashboard",
            value: {
              "notes.created": undefined,
              "notes.deleted": { id: "dashboard.single" },
            },
          },
        ],
      } as Partial<SnapshotInput>),
    );
    expect(moduleOf(snapshot, "dashboard")?.subscribes).toEqual([
      { event: "notes.deleted", id: "dashboard.single" },
    ]);
  });
});
