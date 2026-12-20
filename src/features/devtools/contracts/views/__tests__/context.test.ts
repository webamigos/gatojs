import { describe, expect, it } from "vitest";
import type {
  ContextEntryData,
  DevtoolsEntry,
} from "@/shared/lib/devtools/kinds";
import type { DevtoolsSnapshot } from "../../snapshot.types";
import { contextSummary } from "../context";

const contextEntry = (
  seq: number,
  overrides: Partial<ContextEntryData> = {},
): DevtoolsEntry => ({
  seq,
  at: `2026-12-11T10:00:0${seq}.000Z`,
  session: "s1",
  requestId: null,
  page: "/dashboard",
  kind: "context",
  module: null,
  durationMs: null,
  data: {
    outcome: "ok",
    userId: "user-1",
    organizationId: "org-1",
    orgRole: "member",
    userRole: "user",
    serviceMode: false,
    ...overrides,
  },
});

const snapshot = (): DevtoolsSnapshot => ({
  schemaVersion: 2,
  core: { version: "0.61.4", gatoFormat: 14 },
  target: { targetEnv: "local", nodeEnv: "development" },
  flags: {
    MULTI_ORG: true,
    AUTH_PUBLIC_SIGNUP: false,
    ADMIN_IMPERSONATION: false,
  },
  providers: {
    mail: "console",
    storage: "local",
    redis: false,
    database: true,
  },
  modules: [
    {
      key: "uploads",
      version: "1.0.0",
      requiresCore: null,
      compatible: true,
      enabled: true,
      public: false,
      access: "roles",
      routePrefixes: [],
      navIds: [],
      commands: [],
      events: [],
      subscribes: [],
      slots: [],
      permissions: [],
      env: [
        { name: "UPLOADS_BUCKET", present: true },
        { name: "UPLOADS_SECRET", present: false },
      ],
    },
    {
      key: "mail",
      version: null,
      requiresCore: null,
      compatible: true,
      enabled: true,
      public: false,
      access: "roles",
      routePrefixes: [],
      navIds: [],
      commands: [],
      events: [],
      subscribes: [],
      slots: [],
      permissions: [],
      env: [{ name: "SMTP_URL", present: true }],
    },
  ],
  organizationRoles: [],
  hints: [],
});

describe("contextSummary", () => {
  it("has no latest context for an empty list", () => {
    expect(contextSummary([], null)).toEqual({
      latest: null,
      envPresence: [],
      flags: {},
    });
  });

  it("takes the most recent context entry", () => {
    const summary = contextSummary(
      [
        contextEntry(1, { orgRole: "member" }),
        contextEntry(2, { orgRole: "owner", serviceMode: true }),
      ],
      null,
    );

    expect(summary.latest).toEqual({
      outcome: "ok",
      userId: "user-1",
      organizationId: "org-1",
      orgRole: "owner",
      userRole: "user",
      serviceMode: true,
    });
  });

  it("ignores entries of other kinds when picking the latest", () => {
    const other: DevtoolsEntry = {
      ...contextEntry(3, { orgRole: "admin" }),
      kind: "log",
    };

    const summary = contextSummary(
      [contextEntry(1, { orgRole: "member" }), other],
      null,
    );

    expect(summary.latest?.orgRole).toBe("member");
  });

  it("reads flags and env presence from the snapshot, never values", () => {
    const summary = contextSummary([], snapshot());

    expect(summary.flags).toEqual({
      MULTI_ORG: true,
      AUTH_PUBLIC_SIGNUP: false,
      ADMIN_IMPERSONATION: false,
    });
    expect(summary.envPresence).toEqual([
      { name: "UPLOADS_BUCKET", present: true },
      { name: "UPLOADS_SECRET", present: false },
      { name: "SMTP_URL", present: true },
    ]);
  });

  it("lists each env name once when several modules declare it, in first-seen order", () => {
    const base = snapshot();
    const [uploads] = base.modules;
    const shared = [
      { name: "APP_URL", present: true },
      { name: "DATABASE_URL", present: false },
    ];
    const summary = contextSummary([], {
      ...base,
      modules: [
        { ...uploads, key: "auth", env: shared },
        { ...uploads, key: "users", env: shared },
        {
          ...uploads,
          key: "jobs",
          env: [{ name: "REDIS_URL", present: true }],
        },
      ],
    });

    expect(summary.envPresence).toEqual([
      { name: "APP_URL", present: true },
      { name: "DATABASE_URL", present: false },
      { name: "REDIS_URL", present: true },
    ]);
  });

  it("keeps a name repeated later in the list at its first position", () => {
    const base = snapshot();
    const [uploads] = base.modules;
    const summary = contextSummary([], {
      ...base,
      modules: [
        { ...uploads, key: "auth", env: [{ name: "APP_URL", present: true }] },
        {
          ...uploads,
          key: "jobs",
          env: [{ name: "REDIS_URL", present: false }],
        },
        {
          ...uploads,
          key: "users",
          env: [
            { name: "REDIS_URL", present: false },
            { name: "APP_URL", present: true },
          ],
        },
      ],
    });

    expect(summary.envPresence).toEqual([
      { name: "APP_URL", present: true },
      { name: "REDIS_URL", present: false },
    ]);
  });

  it("picks the highest seq even when entries arrive out of order", () => {
    const summary = contextSummary(
      [
        contextEntry(5, { orgRole: "owner" }),
        contextEntry(2, { orgRole: "member" }),
        contextEntry(3, { orgRole: "admin" }),
      ],
      null,
    );

    expect(summary.latest?.orgRole).toBe("owner");
  });

  it("keeps the first entry when two share a seq", () => {
    const summary = contextSummary(
      [
        contextEntry(4, { orgRole: "owner" }),
        contextEntry(4, { orgRole: "member" }),
      ],
      null,
    );

    expect(summary.latest?.orgRole).toBe("owner");
  });
});
