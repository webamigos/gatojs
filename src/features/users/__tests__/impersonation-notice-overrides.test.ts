// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const tables = vi.hoisted(() => ({
  user: {} as Record<string, Row>,
  organization: {} as Record<string, Row>,
  session: {} as Record<string, Row>,
}));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: "console" as "smtp" | "resend" | "console" | undefined,
  RESEND_API_KEY: undefined as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  TARGET_ENV: "test" as string,
  IMPERSONATION_NOTIFY: true,
}));
const i18nConfig = vi.hoisted(() => ({ defaultLocale: "en" as "pl" | "en" }));
const overrides = vi.hoisted(() => ({
  current: {
    en: {
      users: {
        emails: {
          "impersonation-notice": {
            "subject-administrator": "Your admin opened your account",
          },
        },
      },
    },
  } as unknown,
}));

vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(
    overrides.current,
  ),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));
vi.mock("@/i18n/config", () => ({
  locales: ["pl", "en"],
  get defaultLocale() {
    return i18nConfig.defaultLocale;
  },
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

let capture: ReturnType<Testing["captureMail"]>;
let subscriber: Subscriber;

const STARTED_AT = "2026-12-15T09:00:00.000Z";
const EXPIRES_AT = "2026-12-15T10:00:00.000Z";

function startedEvent(sessionId: string, actor: string) {
  tables.session[sessionId] = {
    id: sessionId,
    userId: "u-target",
    createdAt: new Date(STARTED_AT),
    expiresAt: new Date(EXPIRES_AT),
    impersonatedBy: actor,
  };
  return Object.freeze({
    id: "0190a000-0000-7000-8000-000000000001",
    occurredAt: "2026-12-19T10:00:00.000Z",
    name: "users.impersonation-started",
    organizationId: "org-acme",
    actorUserId: actor,
    serviceMode: false,
    impersonatedBy: null,
    payload: Object.freeze({
      targetUserId: "u-target",
      reason: "TICKET-42",
      sessionId,
      expiresAt: EXPIRES_AT,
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
  tables.user["u-super"] = {
    id: "u-super",
    email: "super@example.com",
    role: "superadmin",
  };
  tables.organization["org-acme"] = {
    id: "org-acme",
    name: "Acme",
    timezone: "Europe/Warsaw",
  };
  i18nConfig.defaultLocale = "en";
  error.mockReset();
  warn.mockReset();
  vi.resetModules();
  const testing = await import("@/shared/lib/mail/testing");
  capture = testing.captureMail();
  const { subscribers } = await import("../subscribers");
  const entry = (subscribers as Record<string, unknown>)[
    "users.impersonation-started"
  ];
  subscriber = (Array.isArray(entry) ? entry[0] : entry) as Subscriber;
});

afterEach(() => {
  capture.restore();
});

describe("users impersonation notice subscriber: project message overrides", () => {
  it("an admin actor's notice uses the overridden administrator subject", async () => {
    await subscriber.run(startedEvent("s-admin", "u-admin"));

    expect(error).not.toHaveBeenCalled();
    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0].subject).toBe("Your admin opened your account");
  });

  it("a superadmin actor's notice keeps the shipped service-team subject", async () => {
    await subscriber.run(startedEvent("s-super", "u-super"));

    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0].subject).toBe(
      "The support team signed in to your account",
    );
  });

  it("an en override does not change the pl notice", async () => {
    i18nConfig.defaultLocale = "pl";

    await subscriber.run(startedEvent("s-admin-pl", "u-admin"));

    expect(capture.sent).toHaveLength(1);
    expect(capture.sent[0].subject).toBe(
      "Administrator Twojej organizacji otworzył Twoje konto",
    );
  });
});
