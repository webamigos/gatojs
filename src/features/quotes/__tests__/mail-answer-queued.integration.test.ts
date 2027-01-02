import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => ({
  default: {
    security: { requestTenantGuard: "error" },
    organizationRoles: (await import("./approval-roles-fixture"))
      .APPROVAL_ROLES,
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () => (await import("./next-fixture")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("./next-fixture")).routingWithLinks,
);

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { accept, savedOn, seedShared, storedAnswers } from "./answer-fixture";
import { createApprovalWorld, type ApprovalWorld } from "./approval-fixture";
import { isInstalled } from "./installed-modules";
import { NOW } from "./quotes-fixture";

let mails: MailCapture;

let world: ApprovalWorld;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  world = await createApprovalWorld();
  await prisma.$executeRawUnsafe("DELETE FROM job_outbox");
  mails = captureMail();
});

afterEach(() => {
  mails.restore();
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

function queuedMails() {
  return withoutTenantScope("test assertion", () =>
    prisma.$queryRawUnsafe<{ organizationId: string; to: string }[]>(
      `SELECT organization_id::text AS "organizationId",
              envelope->'payload'->>'to' AS "to"
         FROM job_outbox WHERE job = 'jobs.send-mail'`,
    ),
  );
}

describe.runIf(isInstalled("jobs"))(
  "the mail about an answer with the module of jobs",
  () => {
    it("waits in the queue and is not sent by the request of the customer", async () => {
      const quote = await seedShared(world);

      expect(await accept(quote)).toEqual(savedOn("2027-03-01"));

      expect(mails.sent).toMatchObject([
        { to: "marek@example.com", delivery: "queued", error: null },
      ]);
      expect(await queuedMails()).toEqual([
        { organizationId: world.orgA, to: "marek@example.com" },
      ]);
      expect(await storedAnswers(quote.id)).toHaveLength(1);
    });
  },
);
