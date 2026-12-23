import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { currentSession, audited } = vi.hoisted(() => ({
  audited: [] as unknown[],
  currentSession: {
    value: null as null | {
      user: { id: string; role: string };
      session: { id: string; activeOrganizationId: string | null };
    },
  },
}));

vi.mock("@/gato.config", () => ({
  default: {
    auth: { twoFactor: true },
    security: { requestTenantGuard: "error" },
  },
}));
vi.mock("@/server-registry.generated", async () => {
  const { queuedProbeRegistry } =
    await import("@/shared/lib/events/__tests__/queued-probe-registry");
  return {
    ...(await import("@/test/message-registry")).messageRegistry(),
    ...queuedProbeRegistry({
      module: "users",
      declared: {},
      subscribedTo: ["users.two-factor-reset"],
      subjectField: "userId",
      jobScope: "system",
      auditSinks: [
        async (entry) => {
          audited.push(entry);
        },
      ],
    }),
  };
});
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("@/features/users/__tests__/request-locale-translations"))
      .requestLocaleIntlServer,
);
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: {
    api: { getSession: vi.fn(async () => currentSession.value) },
    options: { secondaryStorage: undefined },
  },
}));

import {
  clearOutbox,
  jobsInstalled,
  outboxRows,
  queuedProbe,
  writingTransaction,
} from "@/shared/lib/events/__tests__/queued-probe-registry";
import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
  resetDatabase,
} from "@/test/integration/database";
import {
  storeVerifications,
  twoFactorStateOf,
  verificationIdentifiers,
} from "@/test/integration/two-factor-rows";
import { resetTwoFactorCommand } from "../reset-two-factor-command";
import { FAILURES } from "./account-command-fixtures";

let admin: { id: string };
let anna: { id: string };
let mails: MailCapture;

beforeEach(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await resetDatabase();
  queuedProbe.reset();
  audited.length = 0;
  mails = captureMail();
  admin = await createUser({ email: "admin@a.example", role: "admin" });
  anna = await createUser({ email: "anna@example.com" });
  await prisma.user.update({
    where: { id: anna.id },
    data: {
      twoFactorEnabled: true,
      twoFactor: {
        create: { secret: "stored-secret", backupCodes: "stored-codes" },
      },
    },
  });
  await createSession({ userId: anna.id, activeOrganizationId: null });
  await storeVerifications([
    { identifier: "2fa-anna", value: anna.id },
    { identifier: "trust-device-anna", value: anna.id },
  ]);
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: admin.id, role: "owner" }],
  });
  const session = await createSession({
    userId: admin.id,
    activeOrganizationId: orgA.id,
  });
  currentSession.value = {
    user: { id: admin.id, role: "admin" },
    session: { id: session.id, activeOrganizationId: orgA.id },
  };
});

afterEach(() => {
  mails.restore();
});

afterAll(async () => {
  if (jobsInstalled) {
    await clearOutbox();
  }
  await prisma.$disconnect();
});

describe.skipIf(!jobsInstalled)(
  "users.reset-two-factor: the event commits or rolls back with the reset",
  () => {
    it("writes one outbox row in the transaction of the user row and delivers the event once", async () => {
      const result = await resetTwoFactorCommand({ userId: anna.id });

      expect(result).toEqual({ success: true, data: { userId: anna.id } });
      const rows = await outboxRows();
      expect(rows).toEqual([
        {
          organizationId: null,
          payload: { subject: anna.id },
          transaction: expect.stringMatching(/^[0-9]+$/),
        },
      ]);
      expect(await writingTransaction("users", anna.id)).toBe(
        rows[0]?.transaction,
      );
      expect(queuedProbe.delivered).toEqual([
        expect.objectContaining({
          name: "users.two-factor-reset",
          organizationId: null,
          actorUserId: admin.id,
          payload: { userId: anna.id },
        }),
      ]);
    });

    it("a subscriber that fails inside the transaction leaves everything as it was", async () => {
      queuedProbe.failAfterInsert = true;

      const result = await resetTwoFactorCommand({ userId: anna.id });

      expect(result).toEqual(FAILURES.resetTwoFactorFailed.en);
      expect(queuedProbe.inserted).toBe(1);
      expect(await twoFactorStateOf(anna.id)).toEqual({
        twoFactorEnabled: true,
        factorRows: 1,
        sessions: 1,
      });
      expect(await verificationIdentifiers()).toEqual([
        "2fa-anna",
        "trust-device-anna",
      ]);
      expect(await outboxRows()).toEqual([]);
      expect(queuedProbe.delivered).toEqual([]);
      expect(audited).toEqual([]);
      expect(mails.sent).toEqual([]);
    });
  },
);
