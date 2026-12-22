// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma, mockEnv, mockLogger, registry } = vi.hoisted(() => ({
  mockPrisma: {
    session: { create: vi.fn() },
    member: { findFirst: vi.fn() },
    user: { findUnique: vi.fn(), findFirst: vi.fn() },
    organization: { findFirst: vi.fn() },
    $transaction: vi.fn(),
  },
  mockEnv: {
    BETTER_AUTH_SECRET: "s".repeat(32),
    APP_URL: "https://app.example.com/",
    AUTH_PUBLIC_SIGNUP: false,
    MULTI_ORG: false,
    ADMIN_IMPERSONATION: false,
    MAIL_PROVIDER: undefined as string | undefined,
    EMAIL_FROM: "Gato Project <noreply@example.com>",
    TARGET_ENV: "test",
  },
  mockLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  registry: { moduleJobs: [] as unknown[], jobRuntimes: [] as unknown[] },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: mockPrisma,
  authPrisma: mockPrisma,
}));
vi.mock("@/shared/lib/logger", () => ({ logger: mockLogger }));
vi.mock("@/shared/config/project", () => ({
  project: { name: "Acme App", slug: "acme-app" },
}));
vi.mock("@/server-registry.generated", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@/server-registry.generated")>();
  return {
    ...original,
    get moduleJobs() {
      return registry.moduleJobs;
    },
    get jobRuntimes() {
      return registry.jobRuntimes;
    },
  };
});

import { z } from "zod";
import { auth } from "../index";
import type { MailCapture } from "@/shared/lib/mail/testing";
import { captureMail } from "@/shared/lib/mail/testing";
import { createJobRegistry } from "@/shared/lib/jobs";
import { createMemoryJobRuntime } from "@/shared/lib/jobs/testing";

type ResetHook = (
  data: { user: { email: string }; url: string; token: string },
  request?: Request,
) => Promise<void>;
type InvitationHook = (
  data: {
    id: string;
    email: string;
    organization: { name: string };
    inviter: { user: { name?: string } };
  },
  request?: Request,
) => Promise<void>;

const sendResetPassword = auth.options.emailAndPassword
  ?.sendResetPassword as unknown as ResetHook;

const sendInvitationEmail = (
  auth.options.plugins?.find((plugin) => plugin.id === "organization") as
    { options: { sendInvitationEmail: InvitationHook } } | undefined
)?.options.sendInvitationEmail as InvitationHook;

let outbox: MailCapture;
let runtime: ReturnType<typeof createMemoryJobRuntime>;

beforeEach(() => {
  mockLogger.info.mockReset();
  mockLogger.warn.mockReset();
  mockLogger.error.mockReset();
  const payload = z.object({
    to: z.string(),
    subject: z.string(),
    html: z.string(),
    text: z.string(),
    templateId: z.string().optional(),
  });
  const modules = [
    {
      module: "jobs",
      value: {
        "jobs.send-mail": {
          scope: "organization",
          payload,
          run: () => undefined,
        },
        "jobs.send-system-mail": {
          scope: "system",
          payload,
          run: () => undefined,
        },
      },
    },
  ];
  runtime = createMemoryJobRuntime({
    registry: createJobRegistry({ jobs: modules as never, schedules: [] }),
  });
  registry.moduleJobs.splice(0, registry.moduleJobs.length, ...modules);
  registry.jobRuntimes.splice(0, registry.jobRuntimes.length, runtime);
  outbox = captureMail();
});

afterEach(() => {
  outbox.restore();
});

describe("core auth mails with a jobs runtime available", () => {
  it("sends the password reset mail directly and sensitive, and queues nothing", async () => {
    await sendResetPassword({
      user: { email: "ann@example.com" },
      url: "https://app.example.com/reset-password/tok123?callbackURL=%2F",
      token: "tok123",
    });

    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: "auth.password-reset",
      delivery: "direct",
      sensitive: true,
    });
    expect(runtime.entries).toEqual([]);
  });

  it("sends the invitation mail directly and sensitive, and queues nothing", async () => {
    await sendInvitationEmail({
      id: "inv_1",
      email: "bob@example.com",
      organization: { name: "Acme" },
      inviter: { user: { name: "Ann" } },
    });

    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      templateId: "organizations.invitation",
      delivery: "direct",
      sensitive: true,
    });
    expect(runtime.entries).toEqual([]);
  });

  it("sends the welcome set-password mail directly and sensitive, and queues nothing", async () => {
    const mail = await import("@/shared/lib/mail");
    const emails = await import("@/shared/lib/mail/emails");

    await mail.sendEmail({
      template: emails.welcomeSetPasswordEmail,
      to: "new@example.com",
      props: { resetUrl: "https://app.example.com/reset-password/tok9" },
      locale: "en",
    });

    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]).toMatchObject({
      delivery: "direct",
      sensitive: true,
    });
    expect(runtime.entries).toEqual([]);
  });
});
