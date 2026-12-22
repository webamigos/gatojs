// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY_ID = "0b7f1c2e-3d4a-4b5c-8d6e-7f8091a2b3c4";
const NEW_KEY_ID = "9c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5";

const {
  apiKeyRead,
  apiKeyWrites,
  prismaFake,
  txFake,
  enqueue,
  mockTrackAudit,
  timeline,
} = vi.hoisted(() => {
  process.env.API_KEY_PEPPER = "unit-test-pepper-".padEnd(48, "x");
  const timeline: string[] = [];
  const written = <T>(result: T) =>
    vi.fn<(args: { where?: Record<string, unknown> }) => Promise<T>>(
      async () => {
        timeline.push("write");
        return result;
      },
    );
  const apiKeyRead = { findFirst: vi.fn() };
  const apiKeyWrites = {
    count: vi.fn(async () => 0),
    create: written({ id: "9c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5" }),
    updateMany: written({ count: 1 }),
    deleteMany: written({ count: 1 }),
  };
  const txFake = {
    apiKey: { ...apiKeyRead, ...apiKeyWrites },
    $executeRaw: vi.fn(async () => 0),
  };
  const prismaFake = {
    apiKey: apiKeyRead,
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => {
      timeline.push("begin");
      const result = await work(txFake);
      timeline.push("commit");
      return result;
    },
  };
  return {
    apiKeyRead,
    apiKeyWrites,
    prismaFake,
    txFake,
    enqueue: vi.fn(),
    mockTrackAudit: vi.fn(),
    timeline,
  };
});

vi.mock("@/env", () => ({
  env: { MULTI_ORG: false, API_KEY_PEPPER: process.env.API_KEY_PEPPER },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: prismaFake }));
vi.mock("@/shared/lib/auth/org-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/auth/org-context")>()),
  getOrgContext: async () => ({
    userId: "user-1",
    organizationId: "org-1",
    orgRole: "owner",
    userRole: "user",
    serviceMode: false,
    impersonatedBy: null,
  }),
}));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: (event: unknown) => mockTrackAudit(event),
}));
vi.mock("@/shared/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("next-intl/server", async () => {
  const { createApiKeysIntlMock } = await import("./api-keys-intl-fixture");
  return createApiKeysIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
});
vi.mock("@/i18n/routing", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Gato Project", slug: "gato-project" },
}));
vi.mock("@/modules.generated", () => ({
  modules: [{ key: "api-keys", apiScopes: [{ key: "organization:read" }] }],
}));
vi.mock("@/server-registry.generated", async () => {
  const { z } = await import("zod");
  const { events } = await import("@/features/api-keys/events");
  const subscribers = [
    { id: "probe.plain", run: () => void timeline.push("plain") },
    {
      id: "probe.queued",
      queued: {
        job: "probe.record",
        payload: (event: { payload: { apiKeyId: string } }) => ({
          subject: event.payload.apiKeyId,
        }),
      },
    },
  ];
  const perEvent = (event: string) =>
    subscribers.map((entry) => ({ ...entry, id: `${entry.id}-${event}` }));
  return {
    gatoConfig: {},
    auditSinks: [],
    moduleCommandHooks: [],
    moduleSchedules: [],
    moduleEvents: [{ module: "api-keys", value: events }],
    moduleJobs: [
      {
        module: "probe",
        value: {
          "probe.record": {
            scope: "organization",
            payload: z.object({ subject: z.string() }),
            run: () => undefined,
          },
        },
      },
    ],
    jobRuntimes: [{ enqueue }],
    moduleSubscribers: [
      {
        module: "probe",
        value: {
          "api-keys.created": perEvent("created"),
          "api-keys.revoked": perEvent("revoked"),
          "api-keys.deleted": perEvent("deleted"),
        },
      },
    ],
  };
});

import {
  createApiKeyCommand,
  deleteApiKeyCommand,
  revokeApiKeyCommand,
} from "../api-key-commands";

const createKey = () =>
  createApiKeyCommand({
    name: "CRM",
    scopes: ["organization:read"],
    expiresInDays: null,
  });
const revokeKey = () => revokeApiKeyCommand({ id: KEY_ID });
const deleteKey = () => deleteApiKeyCommand({ id: KEY_ID });

beforeEach(() => {
  timeline.length = 0;
  mockTrackAudit.mockReset();
  apiKeyRead.findFirst.mockResolvedValue({
    name: "CRM",
    displayPrefix: "gato_project_live_abcdef",
    revokedAt: null,
  });
  enqueue.mockReset();
  enqueue.mockImplementation(async () => {
    timeline.push("enqueue");
    return { outboxId: "outbox-1", duplicate: false };
  });
});

describe("api key commands: queued subscribers join the transaction of the write", () => {
  it.each([
    ["create", createKey, NEW_KEY_ID],
    ["revoke", revokeKey, KEY_ID],
    ["delete", deleteKey, KEY_ID],
  ])(
    "%s writes and enqueues inside one transaction, the plain subscriber runs after the commit",
    async (_name, run, subject) => {
      const result = await run();

      expect(result.success).toBe(true);
      expect(timeline).toEqual([
        "begin",
        "write",
        "enqueue",
        "commit",
        "plain",
      ]);
      expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
        organizationId: "org-1",
        envelope: { payload: { subject } },
      });
      expect(enqueue.mock.calls[0]?.[1]?.tx).toBe(txFake);
    },
  );

  it.each([
    ["create", createKey, "api-keys.create-failed", "Could not create the key"],
    ["revoke", revokeKey, "api-keys.revoke-failed", "Could not revoke the key"],
    ["delete", deleteKey, "api-keys.delete-failed", "Could not delete the key"],
  ])(
    "%s fails, commits nothing and leaves no audit entry when the enqueue fails",
    async (_name, run, code, error) => {
      enqueue.mockRejectedValue(new Error("insert failed"));

      const result = await run();

      expect(result).toEqual({ success: false, code, error });
      expect(timeline).toEqual(["begin", "write"]);
      expect(mockTrackAudit).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["revoke", revokeKey, "updateMany"],
    ["delete", deleteKey, "deleteMany"],
  ] as const)(
    "%s filters its write by the organization of the context and enqueues nothing when no row matched",
    async (_name, run, method) => {
      apiKeyWrites[method].mockResolvedValueOnce({ count: 0 });

      const result = await run();

      expect(result).toEqual({ success: true });
      expect(apiKeyWrites[method].mock.lastCall?.[0]?.where).toMatchObject({
        id: KEY_ID,
        organizationId: "org-1",
      });
      expect(enqueue).not.toHaveBeenCalled();
      expect(timeline).not.toContain("plain");
    },
  );
});
