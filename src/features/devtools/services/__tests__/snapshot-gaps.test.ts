// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";
import { buildSnapshot } from "../snapshot";

type SnapshotInput = Parameters<typeof buildSnapshot>[0];

const nav = (id?: string) => ({
  ...(id === undefined ? {} : { id }),
  href: "/x",
  labelKey: "n",
  icon: "i",
  order: 1,
});

function input(
  processEnv: Record<string, string | undefined>,
  overrides: Partial<SnapshotInput> = {},
): SnapshotInput {
  return {
    modules: [
      { key: "alpha", nav: [], routePrefixes: [] },
      { key: "beta", nav: [], routePrefixes: [] },
    ] as ModuleDef[],
    gatoConfig: {},
    state: {
      gatoFormat: 7,
      modules: {
        core: { version: "0.61.4", manifest: { name: "core", env: [] } },
        alpha: {
          version: "1.0.0",
          manifest: {
            name: "alpha",
            env: [{ name: "ALPHA_ONE" }, { name: "ALPHA_TWO" }],
          },
        },
      },
      projectModules: {},
    },
    coreEnvNames: [],
    events: [],
    subscribers: [],
    slotContributions: [],
    mailTransports: [],
    processEnv,
    ...overrides,
  } as SnapshotInput;
}

const local = { NODE_ENV: "development", TARGET_ENV: "local" };

function moduleOf(snapshot: ReturnType<typeof buildSnapshot>, key: string) {
  return snapshot.modules.find((entry) => entry.key === key);
}

describe("buildSnapshot mail provider", () => {
  it("reports misconfigured when resend is chosen and mail-resend is not installed", () => {
    expect(
      buildSnapshot(
        input({ ...local, MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_k1" }),
      ).providers.mail,
    ).toBe("misconfigured");
  });

  it("reports resend when it is chosen and mail-resend is enabled", () => {
    expect(
      buildSnapshot(
        input(
          { ...local, MAIL_PROVIDER: "resend", RESEND_API_KEY: "re_k1" },
          {
            mailTransports: [
              {
                id: "resend",
                module: "mail-resend",
                enabled: true,
                detectFrom: "RESEND_API_KEY",
              },
            ],
          },
        ),
      ).providers.mail,
    ).toBe("resend");
  });

  it("lowercases MAIL_PROVIDER before matching a transport id", () => {
    expect(
      buildSnapshot(
        input(
          { ...local, MAIL_PROVIDER: "SES" },
          {
            mailTransports: [{ id: "ses", module: "mail-ses", enabled: true }],
          },
        ),
      ).providers.mail,
    ).toBe("ses");
  });

  it("ignores a whitespace-only SMTP_URL when detecting the provider", () => {
    expect(
      buildSnapshot(input({ ...local, SMTP_URL: "   " })).providers.mail,
    ).toBe("console");
  });
});

describe("buildSnapshot storage provider", () => {
  it.each([
    [undefined, "local"],
    ["", "local"],
    ["local", "local"],
    ["s3", "s3"],
    ["gcs", "unknown"],
  ])("STORAGE_PROVIDER %j is %s", (value, expected) => {
    expect(
      buildSnapshot(input({ ...local, STORAGE_PROVIDER: value })).providers
        .storage,
    ).toBe(expected);
  });
});

describe("buildSnapshot target", () => {
  it("defaults nodeEnv to development when NODE_ENV is unset", () => {
    expect(buildSnapshot(input({ TARGET_ENV: "local" })).target).toEqual({
      targetEnv: "local",
      nodeEnv: "development",
    });
  });

  it("reports NODE_ENV and the target derived from it", () => {
    expect(buildSnapshot(input({ NODE_ENV: "production" })).target).toEqual({
      targetEnv: "production",
      nodeEnv: "production",
    });
  });

  it("reports a TARGET_ENV different from NODE_ENV", () => {
    expect(
      buildSnapshot(input({ NODE_ENV: "production", TARGET_ENV: "staging" }))
        .target,
    ).toEqual({ targetEnv: "staging", nodeEnv: "production" });
  });
});

describe("buildSnapshot flags and presence", () => {
  it("reads AUTH_PUBLIC_SIGNUP true as true and leaves the others false", () => {
    expect(
      buildSnapshot(input({ ...local, AUTH_PUBLIC_SIGNUP: "true" })).flags,
    ).toEqual({
      MULTI_ORG: false,
      AUTH_PUBLIC_SIGNUP: true,
      ADMIN_IMPERSONATION: false,
    });
  });

  it("reads unset flags as false", () => {
    expect(buildSnapshot(input(local)).flags).toEqual({
      MULTI_ORG: false,
      AUTH_PUBLIC_SIGNUP: false,
      ADMIN_IMPERSONATION: false,
    });
  });

  it("treats a whitespace-only module variable as unset", () => {
    expect(
      moduleOf(buildSnapshot(input({ ...local, ALPHA_ONE: "   " })), "alpha")
        ?.env,
    ).toContainEqual({ name: "ALPHA_ONE", present: false });
  });

  it("treats a whitespace-only REDIS_URL and DATABASE_URL as absent", () => {
    expect(
      buildSnapshot(input({ ...local, REDIS_URL: "  ", DATABASE_URL: "  " }))
        .providers,
    ).toMatchObject({ redis: false, database: false });
  });

  it("lists exactly the manifest env names of an installed module, in order", () => {
    expect(
      moduleOf(buildSnapshot(input({ ...local, ALPHA_TWO: "v" })), "alpha")
        ?.env,
    ).toEqual([
      { name: "ALPHA_ONE", present: false },
      { name: "ALPHA_TWO", present: true },
    ]);
  });
});

describe("buildSnapshot module fields", () => {
  it("defaults commands to an empty list", () => {
    expect(moduleOf(buildSnapshot(input(local)), "alpha")?.commands).toEqual(
      [],
    );
  });

  it("lists only the nav items that have an id", () => {
    const snapshot = buildSnapshot(
      input(local, {
        modules: [
          {
            key: "alpha",
            nav: [nav("first"), nav(), nav("second")],
            routePrefixes: [],
          },
        ],
      }),
    );
    expect(moduleOf(snapshot, "alpha")?.navIds).toEqual(["first", "second"]);
  });

  it("lists events, subscriptions and slots only on the module that owns them", () => {
    const snapshot = buildSnapshot(
      input(local, {
        events: [
          { module: "alpha", value: { "alpha.made": {} } },
          { module: "beta", value: { "beta.made": {} } },
        ],
        subscribers: [
          { module: "alpha", value: { "beta.made": { id: "alpha.on-beta" } } },
          { module: "beta", value: { "alpha.made": { id: "beta.on-alpha" } } },
        ],
        slotContributions: [
          { module: "alpha", slot: "app.root", id: "a", priority: 1 },
          { module: "beta", slot: "app.root", id: "b", priority: 2 },
        ],
      }),
    );
    expect(moduleOf(snapshot, "alpha")).toMatchObject({
      events: ["alpha.made"],
      subscribes: [{ event: "beta.made", id: "alpha.on-beta" }],
      slots: [{ slot: "app.root", id: "a", priority: 1 }],
    });
    expect(moduleOf(snapshot, "beta")).toMatchObject({
      events: ["beta.made"],
      subscribes: [{ event: "alpha.made", id: "beta.on-alpha" }],
      slots: [{ slot: "app.root", id: "b", priority: 2 }],
    });
  });

  it("gives a module without an installed entry the core env names", () => {
    expect(
      moduleOf(
        buildSnapshot(
          input(
            { ...local, AUTH_SECRET: "x" },
            { coreEnvNames: ["AUTH_SECRET", "APP_URL"] },
          ),
        ),
        "beta",
      )?.env,
    ).toEqual([
      { name: "AUTH_SECRET", present: true },
      { name: "APP_URL", present: false },
    ]);
  });
});
