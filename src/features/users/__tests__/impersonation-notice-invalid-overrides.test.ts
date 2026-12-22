// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogs, type LogCapture } from "@/test/logs";

type Row = Record<string, unknown>;

const tables = vi.hoisted(() => ({
  user: {} as Record<string, Row>,
  organization: {} as Record<string, Row>,
  session: {} as Record<string, Row>,
}));
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as const,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  TARGET_ENV: "test" as string,
  IMPERSONATION_NOTIFY: true,
}));

vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry({
    en: {
      users: {
        emails: {
          "impersonation-notice": { "subject-unknown": "Not a shipped key" },
        },
      },
    },
  }),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));
vi.mock("@/i18n/config", () => ({
  locales: ["pl", "en"],
  defaultLocale: "en",
}));

function delegate(table: Record<string, Row>) {
  const find = async (args: { where: { id?: string } }) =>
    table[args.where.id ?? ""] ?? null;
  return { findUnique: find, findFirst: find };
}

vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    user: delegate(tables.user),
    organization: delegate(tables.organization),
    session: delegate(tables.session),
  },
}));

type Testing = typeof import("@/shared/lib/mail/testing");
type Subscriber = {
  id: string;
  run: (event: unknown) => Promise<void> | void;
};

let mailCapture: ReturnType<Testing["captureMail"]>;
let logs: LogCapture;
let subscriber: Subscriber;

function startedEvent(sessionId: string) {
  tables.session[sessionId] = {
    id: sessionId,
    userId: "u-target",
    createdAt: new Date("2026-12-15T09:00:00.000Z"),
    expiresAt: new Date("2026-12-15T10:00:00.000Z"),
    impersonatedBy: "u-admin",
  };
  return Object.freeze({
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "users.impersonation-started",
    organizationId: "org-acme",
    actorUserId: "u-admin",
    serviceMode: false,
    impersonatedBy: null,
    payload: Object.freeze({
      targetUserId: "u-target",
      reason: "TICKET-42",
      sessionId,
      expiresAt: "2026-12-15T10:00:00.000Z",
    }),
  });
}

beforeEach(async () => {
  tables.user["u-target"] = {
    id: "u-target",
    email: "target@example.com",
    role: "user",
  };
  tables.user["u-admin"] = {
    id: "u-admin",
    email: "admin@example.com",
    role: "admin",
  };
  tables.organization["org-acme"] = {
    id: "org-acme",
    name: "Acme",
    timezone: "Europe/Warsaw",
  };
  vi.resetModules();
  logs = captureLogs();
  const testing = await import("@/shared/lib/mail/testing");
  mailCapture = testing.captureMail();
  const { subscribers } = await import("../subscribers");
  const entry = (subscribers as Record<string, unknown>)[
    "users.impersonation-started"
  ];
  subscriber = (Array.isArray(entry) ? entry[0] : entry) as Subscriber;
});

afterEach(() => {
  mailCapture.restore();
  logs.restore();
});

describe("users impersonation notice subscriber: invalid project message overrides", () => {
  it("logs an error naming the invalid overrides with its own code", async () => {
    await subscriber.run(startedEvent("s-invalid"));

    const errors = logs.records.filter((record) => record.level === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toBe(
      "Impersonation notice failed: invalid message overrides",
    );
    expect(errors[0]?.attributes.code).toBe("MESSAGE_OVERRIDES_INVALID");
    expect(errors[0]?.attributes["err.type"]).toBe("MessageOverrideError");
    expect(errors[0]?.attributes.sessionId).toBe("s-invalid");
    expect(errors[0]?.attributes.organizationId).toBe("org-acme");
  });

  it("does not rethrow, so the job succeeds, and sends no notice", async () => {
    await expect(
      subscriber.run(startedEvent("s-invalid-job")),
    ).resolves.toBeUndefined();

    expect(mailCapture.sent).toHaveLength(0);
  });
});
