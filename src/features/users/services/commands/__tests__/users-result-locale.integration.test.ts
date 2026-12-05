import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeSignedCookie } from "better-call";

const { headerStore, requestState } = vi.hoisted(() => ({
  headerStore: {
    current: undefined as
      import("node:async_hooks").AsyncLocalStorage<Headers> | undefined,
  },
  requestState: { path: "/users", rejectTranslations: false },
}));

vi.mock("@/server-registry.generated", async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  headerStore.current = new AsyncLocalStorage<Headers>();
  return {
    gatoConfig: {},
    env: (await import("@gatojs/env")).createEnv([]),
    authPlugins: [],
    auditSinks: [],
    moduleCommandHooks: [
      {
        module: "users",
        command: "users.ban",
        hook: {
          id: "users.billing-guard",
          before: async (input: Record<string, unknown>) => {
            if (input.reason === "billing") {
              const { DomainError } =
                await import("@/shared/utils/error-handling");
              throw new DomainError("Konto rozliczeniowe");
            }
            return input;
          },
        },
      },
    ],
    moduleEvents: [],
    moduleSubscribers: [],
  };
});
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => headerStore.current?.getStore() ?? new Headers()),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next-intl/server", () => ({
  getRequestConfig: (config: unknown) => config,
  getLocale: async () => (requestState.path.startsWith("/en") ? "en" : "pl"),
  getTranslations: async (namespace: string) => {
    if (requestState.rejectTranslations) {
      throw new Error("translations unavailable");
    }
    const { createTranslator } = await import("use-intl/core");
    const requestConfig = (await import("@/i18n/request")).default as (params: {
      requestLocale: Promise<string | undefined>;
    }) => Promise<{
      locale: string;
      messages: Record<string, unknown>;
    }>;
    const segment = requestState.path.split("/")[1];
    const config = await requestConfig({
      requestLocale: Promise.resolve(segment === "en" ? "en" : undefined),
    });
    return createTranslator({
      locale: config.locale,
      messages: config.messages as never,
      namespace: namespace as never,
    });
  },
}));
vi.mock("@/i18n/routing", async () => {
  const { locales, defaultLocale } = await import("@/i18n/config");
  return {
    routing: { locales, defaultLocale, localePrefix: "as-needed" },
    redirect: vi.fn(() => {
      throw new Error("NEXT_REDIRECT");
    }),
  };
});
vi.mock("@/shared/lib/mailer", () => ({
  sendWelcomeSetPasswordEmail: vi.fn(async () => ({ data: null })),
  sendPasswordResetEmail: vi.fn(async () => undefined),
  sendOrganizationInvitationEmail: vi.fn(async () => undefined),
}));

import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import { banUserCommand } from "../ban-user-command";
import { unbanUserCommand } from "../unban-user-command";
import { MESSAGES, SERVICE_MODE_TEXT } from "./account-command-fixtures";

type Ids = { id: string };

let world: {
  admin: Ids;
  superadmin: Ids;
  owner: Ids;
  target: Ids;
  orgA: Ids;
  adminHeaders: Headers;
  superadminHeaders: Headers;
  ownerHeaders: Headers;
};

async function headersForToken(token: string): Promise<Headers> {
  const cookie = await serializeSignedCookie(
    "better-auth.session_token",
    token,
    process.env.BETTER_AUTH_SECRET ?? "",
  );
  return new Headers({ cookie: cookie.split(";")[0] ?? "" });
}

async function headersFor(
  userId: string,
  activeOrganizationId: string,
  impersonatedBy: string | null = null,
): Promise<Headers> {
  const session = await createSession({ userId, activeOrganizationId });
  if (impersonatedBy !== null) {
    await prisma.session.update({
      where: { id: session.id },
      data: { impersonatedBy },
    });
  }
  const { token } = await prisma.session.findUniqueOrThrow({
    where: { id: session.id },
    select: { token: true },
  });
  return headersForToken(token);
}

function as<T>(headers: Headers, work: () => Promise<T>): Promise<T> {
  const store = headerStore.current;
  if (store === undefined) {
    throw new Error("header store missing");
  }
  return store.run(headers, work);
}

async function withTrigger(
  statements: { create: string[]; drop: string[] },
  work: () => Promise<void>,
) {
  for (const statement of statements.create) {
    await prisma.$executeRawUnsafe(statement);
  }
  try {
    await work();
  } finally {
    for (const statement of statements.drop) {
      await prisma.$executeRawUnsafe(statement);
    }
  }
}

const FAIL_SESSION_DELETE = {
  create: [
    `CREATE OR REPLACE FUNCTION fail_session_delete() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END; $$ LANGUAGE plpgsql`,
    `CREATE TRIGGER fail_session_delete BEFORE DELETE ON "sessions" FOR EACH ROW EXECUTE FUNCTION fail_session_delete()`,
  ],
  drop: [
    `DROP TRIGGER IF EXISTS fail_session_delete ON "sessions"`,
    `DROP FUNCTION IF EXISTS fail_session_delete()`,
  ],
};

const FAIL_USER_RESTORE = {
  create: [
    `CREATE OR REPLACE FUNCTION fail_user_restore() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END; $$ LANGUAGE plpgsql`,
    `CREATE TRIGGER fail_user_restore BEFORE UPDATE ON "users" FOR EACH ROW WHEN (NEW.banned = false) EXECUTE FUNCTION fail_user_restore()`,
  ],
  drop: [
    `DROP TRIGGER IF EXISTS fail_user_restore ON "users"`,
    `DROP FUNCTION IF EXISTS fail_user_restore()`,
  ],
};

async function suspendTarget() {
  await prisma.user.update({
    where: { id: world.target.id },
    data: { banned: true, banReason: "earlier", banExpires: null },
  });
}

type Scenario = {
  name: string;
  message: { readonly pl: string; readonly en: string };
  run: () => Promise<unknown>;
  prepare?: () => Promise<void>;
  trigger?: { create: string[]; drop: string[] };
};

const SCENARIOS: Scenario[] = [
  {
    name: "ban failed",
    message: MESSAGES.banFailed,
    trigger: FAIL_SESSION_DELETE,
    prepare: async () => {
      await createSession({
        userId: world.target.id,
        activeOrganizationId: world.orgA.id,
      });
    },
    run: () =>
      as(world.adminHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "fraud" }),
      ),
  },
  {
    name: "unban failed",
    message: MESSAGES.unbanFailed,
    trigger: FAIL_USER_RESTORE,
    prepare: suspendTarget,
    run: () =>
      as(world.adminHeaders, () =>
        unbanUserCommand({ userId: world.target.id }),
      ),
  },
  {
    name: "denied",
    message: MESSAGES.denied,
    run: () =>
      as(world.ownerHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "fraud" }),
      ),
  },
  {
    name: "invalid input",
    message: MESSAGES.invalidInput,
    run: () => as(world.adminHeaders, () => banUserCommand({})),
  },
  {
    name: "reason required",
    message: MESSAGES.reasonRequired,
    run: () =>
      as(world.adminHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "   " }),
      ),
  },
  {
    name: "reason too long",
    message: MESSAGES.reasonTooLong,
    run: () =>
      as(world.adminHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "x".repeat(501) }),
      ),
  },
  {
    name: "impersonating",
    message: MESSAGES.impersonating,
    run: async () => {
      const impersonated = await headersFor(
        world.admin.id,
        world.orgA.id,
        world.superadmin.id,
      );
      return as(impersonated, () =>
        banUserCommand({ userId: world.target.id, reason: "fraud" }),
      );
    },
  },
  {
    name: "user not found",
    message: MESSAGES.userNotFound,
    run: () =>
      as(world.adminHeaders, () =>
        banUserCommand({ userId: "no-such-user", reason: "fraud" }),
      ),
  },
  {
    name: "self",
    message: MESSAGES.self,
    run: () =>
      as(world.adminHeaders, () =>
        banUserCommand({ userId: world.admin.id, reason: "fraud" }),
      ),
  },
  {
    name: "superadmin target",
    message: MESSAGES.superadminTarget,
    run: () =>
      as(world.adminHeaders, () =>
        banUserCommand({ userId: world.superadmin.id, reason: "fraud" }),
      ),
  },
  {
    name: "already suspended",
    message: MESSAGES.alreadySuspended,
    prepare: suspendTarget,
    run: () =>
      as(world.adminHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "fraud" }),
      ),
  },
  {
    name: "not suspended",
    message: MESSAGES.notSuspended,
    run: () =>
      as(world.adminHeaders, () =>
        unbanUserCommand({ userId: world.target.id }),
      ),
  },
];

const REQUESTS = [
  ["/en/users", "en"],
  ["/users", "pl"],
] as const;

beforeEach(async () => {
  vi.restoreAllMocks();
  requestState.path = "/users";
  requestState.rejectTranslations = false;
  await resetDatabase();
  const admin = await createUser({ email: "admin@a.example", role: "admin" });
  const superadmin = await createUser({
    email: "serwis@webamigos.example",
    role: "superadmin",
  });
  const owner = await createUser({ email: "owner@a.example" });
  const target = await createUser({ email: "target@a.example" });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: admin.id, role: "owner" },
      { userId: owner.id, role: "owner" },
      { userId: target.id, role: "member" },
    ],
  });
  world = {
    admin,
    superadmin,
    owner,
    target,
    orgA,
    adminHeaders: await headersFor(admin.id, orgA.id),
    superadminHeaders: await headersFor(superadmin.id, orgA.id),
    ownerHeaders: await headersFor(owner.id, orgA.id),
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("users command results follow the request locale", () => {
  it.each(REQUESTS)(
    "the same self-ban refusal is English for %s and Polish for the other request",
    async (path, locale) => {
      requestState.path = path;

      const result = await as(world.adminHeaders, () =>
        banUserCommand({ userId: world.admin.id, reason: "fraud" }),
      );

      expect(result).toEqual({
        success: false,
        error: MESSAGES.self[locale],
      });
    },
  );

  it.each(
    SCENARIOS.flatMap((scenario) =>
      REQUESTS.map(([path, locale]) => [scenario.name, path, locale] as const),
    ),
  )("%s under %s is translated to %s", async (name, path, locale) => {
    const scenario = SCENARIOS.find((candidate) => candidate.name === name);
    if (scenario === undefined) {
      throw new Error(`unknown scenario ${name}`);
    }
    requestState.path = path;
    await scenario.prepare?.();
    let outcome: unknown;
    const execute = async () => {
      outcome = await scenario.run();
    };

    if (scenario.trigger === undefined) {
      await execute();
    } else {
      await withTrigger(scenario.trigger, execute);
    }

    expect(outcome).toEqual({
      success: false,
      error: scenario.message[locale],
    });
  });

  it.each(REQUESTS)(
    "the core service mode text is not a key and comes back unchanged for %s",
    async (path) => {
      requestState.path = path;

      const result = await as(world.superadminHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "fraud" }),
      );

      expect(result).toEqual({ success: false, error: SERVICE_MODE_TEXT });
    },
  );

  it.each(REQUESTS)(
    "the text of a before hook is not a key and comes back unchanged for %s",
    async (path) => {
      requestState.path = path;

      const result = await as(world.adminHeaders, () =>
        banUserCommand({ userId: world.target.id, reason: "billing" }),
      );

      expect(result).toEqual({ success: false, error: "Konto rozliczeniowe" });
    },
  );

  it.each(REQUESTS)(
    "a success result is returned unchanged for %s",
    async (path) => {
      requestState.path = path;

      const result = await as(world.adminHeaders, () =>
        banUserCommand({
          userId: world.target.id,
          reason: "fraud",
          duration: "indefinite",
        }),
      );

      expect(result).toEqual({
        success: true,
        data: { userId: world.target.id, banExpires: null },
      });
    },
  );

  it("a rejecting translation lookup returns the raw key, writes one error log and does not throw", async () => {
    requestState.rejectTranslations = true;
    const error = vi.spyOn(logger, "error");

    const result = await as(world.adminHeaders, () =>
      banUserCommand({ userId: world.admin.id, reason: "fraud" }),
    );

    expect(result).toEqual({ success: false, error: "error-self" });
    expect(error).toHaveBeenCalledTimes(1);
  });
});
