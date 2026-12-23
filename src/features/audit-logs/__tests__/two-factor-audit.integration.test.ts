import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { AuditEvent } from "@/shared/lib/audit";

const { sinkFailure } = vi.hoisted(() => ({
  sinkFailure: { error: null as Error | null },
}));

vi.mock("@/gato.config", () => ({
  default: {
    auth: { twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("../audit-sink", () => ({
  // WHY: the registry imports the sink while audit.ts loads, so importing the writer in the
  // mock factory would wait for itself.
  auditSink: async (event: AuditEvent) => {
    if (sinkFailure.error !== null) {
      throw sinkFailure.error;
    }
    const { writeAuditLog } = await import("../services/write-audit-log");
    await writeAuditLog(event);
  },
}));

import { captureMail } from "@/shared/lib/mail/testing";

const mailCapture = captureMail();

import { auth } from "@/shared/lib/auth";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import {
  openAuthBrowser,
  type AuthBrowser,
} from "@/test/integration/auth-browser";
import {
  createOrganization,
  createSession,
  resetDatabase,
} from "@/test/integration/database";
import {
  BACKUP_CODE_1,
  createPasswordUser,
} from "@/test/integration/two-factor-user";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const ANNA = "anna@example.com";
const BASIA = "basia@example.com";
const PASSWORD = "Password-123";
const CODE_AT_NOW = "559145";
const WRONG_CODE = "829898";

let annaId: string;
let basiaId: string;

async function signedInWithPassword(email: string): Promise<AuthBrowser> {
  const browser = openAuthBrowser(auth.handler);
  const response = await browser.post("/sign-in/email", {
    email,
    password: PASSWORD,
  });
  expect(response.status).toBe(200);
  return browser;
}

async function annaSignedIn(): Promise<AuthBrowser> {
  const browser = await signedInWithPassword(ANNA);
  const response = await browser.post("/two-factor/verify-totp", {
    code: CODE_AT_NOW,
  });
  expect(response.status).toBe(200);
  return browser;
}

function accountRows() {
  return prisma.accountAuditLog.findMany({
    omit: { id: true, createdAt: true },
    orderBy: { id: "asc" },
  });
}

function organizationRows(): Promise<number> {
  return withoutTenantScope("test assertion", () => prisma.auditLog.count());
}

function ownRow(userId: string, action: string, newData: object | null) {
  return {
    subjectUserId: userId,
    actorUserId: userId,
    impersonatedBy: null,
    action,
    oldData: null,
    newData,
    channel: "WEB",
  };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  sinkFailure.error = null;
  mailCapture.clear();
  await resetDatabase();
  annaId = (
    await createPasswordUser({ email: ANNA, password: PASSWORD, factor: "on" })
  ).id;
  basiaId = (
    await createPasswordUser({
      email: BASIA,
      password: PASSWORD,
      factor: "unconfirmed",
    })
  ).id;
  await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: annaId, role: "owner" }],
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(async () => {
  mailCapture.restore();
  await prisma.$disconnect();
});

describe("account rows of the second factor", () => {
  it("turning it on, by a user without an organization, is stored once", async () => {
    const browser = await signedInWithPassword(BASIA);

    const response = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect(response.status).toBe(200);
    expect(await accountRows()).toEqual([
      ownRow(basiaId, "account.two_factor_enabled", null),
    ]);
    expect(await organizationRows()).toBe(0);
  });

  it("turning it off, by the owner of an organization, is stored once and not in the organization's log", async () => {
    const browser = await annaSignedIn();

    const response = await browser.post("/two-factor/disable", {
      password: PASSWORD,
    });

    expect(response.status).toBe(200);
    expect(await accountRows()).toEqual([
      ownRow(annaId, "account.two_factor_disabled", null),
    ]);
    expect(await organizationRows()).toBe(0);
  });

  it("new backup codes are stored once, without the codes", async () => {
    const browser = await annaSignedIn();

    const response = await browser.post("/two-factor/generate-backup-codes", {
      password: PASSWORD,
    });
    const { backupCodes } = (await response.json()) as {
      backupCodes: string[];
    };

    expect(backupCodes).toHaveLength(10);
    const rows = await accountRows();
    expect(rows).toEqual([
      ownRow(annaId, "account.backup_codes_regenerated", null),
    ]);
    const stored = JSON.stringify(rows);
    expect(backupCodes.filter((code) => stored.includes(code))).toEqual([]);
  });

  it("a sign-in with a backup code stores how many are left, not the code", async () => {
    const browser = await signedInWithPassword(ANNA);

    const response = await browser.post("/two-factor/verify-backup-code", {
      code: BACKUP_CODE_1,
    });

    expect(response.status).toBe(200);
    const rows = await accountRows();
    expect(rows).toEqual([
      ownRow(annaId, "account.backup_code_used", { remaining: 1 }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(BACKUP_CODE_1);
  });

  it("a wrong first code, a wrong backup code and a sign-in with the app store nothing", async () => {
    const enrolling = await signedInWithPassword(BASIA);
    const first = await enrolling.post("/two-factor/verify-totp", {
      code: WRONG_CODE,
    });
    const signingIn = await signedInWithPassword(ANNA);
    const backup = await signingIn.post("/two-factor/verify-backup-code", {
      code: "zzzzz-zzzzz",
    });
    const app = await signingIn.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect([first.status, backup.status, app.status]).toEqual([401, 401, 200]);
    expect(await accountRows()).toEqual([]);
  });
});

describe("a failing audit", () => {
  it("leaves the factor on, the other sessions ended and the mail sent, with the failure in the log", async () => {
    const browser = await signedInWithPassword(BASIA);
    await createSession({ userId: basiaId, activeOrganizationId: null });
    const failure = new Error("db down");
    sinkFailure.error = failure;
    const logged = vi
      .spyOn(logger, "error")
      .mockImplementation(() => undefined);

    const response = await browser.post("/two-factor/verify-totp", {
      code: CODE_AT_NOW,
    });

    expect(response.status).toBe(200);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: basiaId },
        select: { twoFactorEnabled: true },
      }),
    ).toEqual({ twoFactorEnabled: true });
    expect(await prisma.session.count({ where: { userId: basiaId } })).toBe(1);
    expect(mailCapture.sent.map(({ to }) => to)).toEqual([BASIA]);
    expect(logged).toHaveBeenCalledWith("trackAudit failed", {
      action: "account.two_factor_enabled",
      organizationId: null,
      subjectUserId: basiaId,
      error: failure,
    });
  });
});
