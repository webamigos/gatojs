import { execFile } from "node:child_process";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { settings, domainEvents } = vi.hoisted(() => ({
  settings: { auth: { twoFactor: true } },
  domainEvents: [] as unknown[],
}));

vi.mock("@/gato.config", () => ({
  default: { ...settings, security: { requestTenantGuard: "error" } },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: settings,
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [
    {
      module: "probe",
      value: {
        "users.two-factor-reset": {
          id: "probe.two-factor-reset",
          run: (event: unknown) => {
            domainEvents.push(event);
          },
        },
      },
    },
  ],
}));

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { EMITTED_EVENT_ID, EMITTED_OCCURRED_AT } from "@/test/event-envelope";
import { createSession, resetDatabase } from "@/test/integration/database";
import {
  storeVerifications,
  twoFactorStateOf,
  verificationIdentifiers,
} from "@/test/integration/two-factor-rows";
import {
  BACKUP_CODE_1,
  BACKUP_CODE_2,
  TWO_FACTOR_SECRET,
  createPasswordUser,
  type FactorState,
} from "@/test/integration/two-factor-user";
import {
  AdminResetTwoFactorError,
  adminResetTwoFactor,
} from "../lib/admin-reset-two-factor";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const PASSWORD = "Password-123";
const SECRET_KEY = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const ON = { twoFactorEnabled: true, factorRows: 1, sessions: 2 };
const RESET = { twoFactorEnabled: false, factorRows: 0, sessions: 0 };
const DONE = "Two-factor authentication was reset for anna@example.com";
const MAIL_WARNING =
  "It was reset, but the email to the user could not be sent";

type CliResult = { code: number; stdout: string; stderr: string };

let annaId: string;
let celinaId: string;
let mails: MailCapture;

function exitCodeOf(error: { code?: unknown } | null): number {
  if (error === null) {
    return 0;
  }
  return typeof error.code === "number" ? error.code : 1;
}

function runCli(
  args: string[],
  options: { stdin?: string; env?: Record<string, string> } = {},
): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(
      path.join(repoRoot, "node_modules/.bin/tsx"),
      ["scripts/admin-reset-two-factor.ts", ...args],
      {
        cwd: repoRoot,
        env: { ...process.env, MAIL_PROVIDER: "console", ...options.env },
      },
      (error, stdout, stderr) => {
        resolve({ code: exitCodeOf(error), stdout, stderr });
      },
    );
    child.stdin?.end(options.stdin ?? "");
  });
}

async function createWithTwoSessions(input: {
  email: string;
  factor: FactorState;
  role?: "user" | "admin" | "superadmin";
}): Promise<string> {
  const { id } = await createPasswordUser({ ...input, password: PASSWORD });
  await createSession({ userId: id, activeOrganizationId: null });
  await createSession({ userId: id, activeOrganizationId: null });
  return id;
}

function resetByEmail(email: string) {
  return adminResetTwoFactor({ email, yes: true, confirm: async () => false });
}

beforeEach(async () => {
  domainEvents.length = 0;
  mails = captureMail();
  await resetDatabase();
  annaId = await createWithTwoSessions({
    email: "anna@example.com",
    factor: "on",
  });
  celinaId = await createWithTwoSessions({
    email: "celina@example.com",
    factor: "on",
  });
  await storeVerifications([
    { identifier: "2fa-anna", value: annaId },
    { identifier: "2fa-celina", value: celinaId },
    { identifier: "trust-device-anna", value: annaId },
  ]);
});

afterEach(() => {
  mails.restore();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("adminResetTwoFactor", () => {
  it("resets only the named user, with one event without an actor and one mail in the default language", async () => {
    const result = await resetByEmail("Anna@Example.com");

    expect(result).toEqual({});
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
    expect(await twoFactorStateOf(celinaId)).toEqual(ON);
    expect(await verificationIdentifiers()).toEqual(["2fa-celina"]);
    expect(domainEvents).toEqual([
      {
        id: EMITTED_EVENT_ID,
        occurredAt: EMITTED_OCCURRED_AT,
        name: "users.two-factor-reset",
        scope: "user",
        organizationId: null,
        actorUserId: null,
        serviceMode: false,
        impersonatedBy: null,
        payload: { userId: annaId },
      },
    ]);
    expect(mails.sent).toHaveLength(1);
    expect(mails.sent[0]).toMatchObject({
      templateId: "auth.two-factor-changed",
      to: "anna@example.com",
      locale: "pl",
      props: { change: "reset", remaining: null, otherSessionsEnded: false },
    });
    expect((mails.sent[0]?.text ?? "").replace(/\s+/g, " ")).toContain(
      "Administrator zresetował uwierzytelnianie dwuskładnikowe.",
    );
  });

  it("resets a superadmin", async () => {
    const serviceId = await createWithTwoSessions({
      email: "service@example.com",
      factor: "on",
      role: "superadmin",
    });

    await resetByEmail("service@example.com");

    expect(await twoFactorStateOf(serviceId)).toEqual(RESET);
  });

  it("refuses a user without the factor and reports nothing", async () => {
    const basiaId = await createWithTwoSessions({
      email: "basia@example.com",
      factor: "none",
    });

    const error = await resetByEmail("basia@example.com").catch(
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(AdminResetTwoFactorError);
    expect((error as Error).message).toBe(
      "Two-factor authentication is not on for this account",
    );
    expect(await twoFactorStateOf(basiaId)).toEqual({
      twoFactorEnabled: false,
      factorRows: 0,
      sessions: 2,
    });
    expect(domainEvents).toEqual([]);
    expect(mails.sent).toEqual([]);
  });

  it("keeps the reset and returns the warning when the mail fails", async () => {
    mails.restore();
    mails = captureMail({ fail: "mail.provider-failed" });

    expect(await resetByEmail("anna@example.com")).toEqual({
      warning: "mail-failed",
    });
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
    expect(domainEvents).toHaveLength(1);
  });
});

describe("npm run admin:reset-two-factor", () => {
  it("with --yes resets the user, exits 0 and prints neither the secret nor a backup code", async () => {
    const { secret, backupCodes } = await prisma.twoFactor.findUniqueOrThrow({
      where: { userId: annaId },
      select: { secret: true, backupCodes: true },
    });

    const result = await runCli(["--email", "anna@example.com", "--yes"], {
      env: { LOG_LEVEL: "debug" },
    });

    expect(result).toMatchObject({ code: 0 });
    expect(result.stdout).toContain(DONE);
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
    expect(await twoFactorStateOf(celinaId)).toEqual(ON);
    const printed = `${result.stdout}${result.stderr}`;
    for (const hidden of [
      TWO_FACTOR_SECRET,
      SECRET_KEY,
      BACKUP_CODE_1,
      BACKUP_CODE_2,
      secret,
      backupCodes,
    ]) {
      expect(printed).not.toContain(hidden);
    }
  });

  it("exits 1 for an unknown address", async () => {
    const result = await runCli(["--email", "x@example.com", "--yes"]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("No user with email x@example.com");
    expect(await twoFactorStateOf(annaId)).toEqual(ON);
  });

  it("exits 1 without --email", async () => {
    const result = await runCli(["--yes"]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Pass --email");
    expect(await twoFactorStateOf(annaId)).toEqual(ON);
  });

  it("exits 1 for a user without the factor", async () => {
    await createWithTwoSessions({
      email: "basia@example.com",
      factor: "none",
    });

    const result = await runCli(["--email", "basia@example.com", "--yes"]);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      "Two-factor authentication is not on for this account",
    );
  });

  it.each([
    ["n", "n\n"],
    ["an empty line", "\n"],
    ["a closed input", ""],
  ])("changes nothing and exits 1 after %s", async (_answer, stdin) => {
    const result = await runCli(["--email", "anna@example.com"], { stdin });

    expect(result.code).toBe(1);
    expect(result.stderr).toContain("Aborted");
    expect(result.stdout).not.toContain(DONE);
    expect(await twoFactorStateOf(annaId)).toEqual(ON);
    expect(await verificationIdentifiers()).toEqual([
      "2fa-anna",
      "2fa-celina",
      "trust-device-anna",
    ]);
  });

  it("resets the user after the answer y", async () => {
    const result = await runCli(["--email", "anna@example.com"], {
      stdin: "y\n",
    });

    expect(result.code).toBe(0);
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
  });

  it("exits 0 with a warning when the mail server does not answer", async () => {
    const result = await runCli(["--email", "anna@example.com", "--yes"], {
      env: { MAIL_PROVIDER: "smtp", SMTP_URL: "smtp://127.0.0.1:1" },
    });

    expect(result.code).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain(MAIL_WARNING);
    expect(await twoFactorStateOf(annaId)).toEqual(RESET);
  });
});
