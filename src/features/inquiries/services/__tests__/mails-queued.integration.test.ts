import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock(
  "next/headers",
  async () => (await import("../../__tests__/next-mocks")).nextHeaders,
);
vi.mock(
  "next-intl/server",
  async () => (await import("../../__tests__/next-mocks")).englishIntl,
);
vi.mock(
  "@/i18n/routing",
  async () => (await import("../../__tests__/next-mocks")).routingThatRedirects,
);
vi.mock("@/shared/lib/redis/client", async (importOriginal) =>
  (await import("../../__tests__/next-mocks")).withoutRedis(
    await importOriginal<typeof import("@/shared/lib/redis/client")>(),
  ),
);
vi.mock("../../inquiry-check", () => ({
  checkInquiry: async () => "accept",
}));

import { captureMail, type MailCapture } from "@/shared/lib/mail/testing";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { ADDRESS, ORG_A } from "../../__tests__/inquiries-data";
import {
  createWorld,
  inquiryInput,
  NOW,
  seedForm,
  SENT,
} from "../../__tests__/inquiries-fixture";
import { isInstalled } from "../../__tests__/installed-modules";
import { submitInquiryCommand } from "../commands/submit-inquiry-command";

let mails: MailCapture;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const { marek } = await createWorld();
  await seedForm(ORG_A, { notifiedUserIds: [marek.id] });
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
         FROM job_outbox WHERE job = 'jobs.send-mail' ORDER BY "to"`,
    ),
  );
}

describe.runIf(isInstalled("jobs"))(
  "the mails about an inquiry with the module of jobs",
  () => {
    it("wait in the queue and are not sent by the request of the visitor", async () => {
      await prisma.$executeRawUnsafe("DELETE FROM job_outbox");

      expect(await submitInquiryCommand(ADDRESS, inquiryInput())).toEqual(SENT);

      expect(mails.sent).toHaveLength(2);
      expect(mails.sent).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            to: "anna@example.com",
            delivery: "queued",
            error: null,
          }),
          expect.objectContaining({
            to: "marek@example.com",
            delivery: "queued",
            error: null,
          }),
        ]),
      );
      expect(await queuedMails()).toEqual([
        { organizationId: ORG_A, to: "anna@example.com" },
        { organizationId: ORG_A, to: "marek@example.com" },
      ]);
    });
  },
);
