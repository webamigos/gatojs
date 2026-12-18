// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: undefined as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  APP_URL: "https://app.example.com",
  TARGET_ENV: "test" as string,
}));
const registry = vi.hoisted(() => ({
  moduleJobs: [] as unknown[],
  jobRuntimes: [] as unknown[],
  config: {} as Record<string, unknown>,
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({
  env: envMock,
  get gatoConfig() {
    return registry.config;
  },
}));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  get moduleJobs() {
    return registry.moduleJobs;
  },
  moduleSchedules: [],
  get jobRuntimes() {
    return registry.jobRuntimes;
  },
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  get gatoConfig() {
    return registry.config;
  },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Emails = typeof import("@/shared/lib/mail/emails");
type Override = typeof import("@/shared/lib/mail/override");
type Notice = typeof import("@/features/users/emails/impersonation-notice");

let mail: Mail;
let testing: Testing;
let emails: Emails;
let override: Override;
let notice: Notice["impersonationNoticeEmail"];
let capture: ReturnType<Testing["captureMail"]> | null;
let runtimeEntries: readonly unknown[];

const RESET_URL = "https://app.example.com/reset-password/tok123";

function customReset() {
  return mail.overrideEmail(emails.passwordResetEmail, {
    subject: () => "Custom reset",
    render: () => <p>Custom body</p>,
  });
}

function configure(
  module: string,
  id: string,
  definition: unknown,
): Record<string, unknown> {
  return {
    modules: {
      [module]: {
        emails: { [id]: { replace: async () => ({ default: definition }) } },
      },
    },
  };
}

async function installMemoryRuntime(): Promise<void> {
  const jobsLib = await import("@/shared/lib/jobs");
  const jobsTesting = await import("@/shared/lib/jobs/testing");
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
          run: vi.fn(),
        },
        "jobs.send-system-mail": {
          scope: "system",
          payload,
          run: vi.fn(),
        },
      },
    },
  ];
  const memory = jobsTesting.createMemoryJobRuntime({
    registry: jobsLib.createJobRegistry({
      jobs: modules as never,
      schedules: [],
    }),
  });
  registry.moduleJobs.splice(0, registry.moduleJobs.length, ...modules);
  registry.jobRuntimes.splice(0, registry.jobRuntimes.length, {
    via: "outbox" as const,
    enqueue: (
      entry: Parameters<typeof memory.enqueue>[0],
      options: Parameters<typeof memory.enqueue>[1],
    ) => memory.enqueue(entry, options),
  });
  runtimeEntries = memory.entries;
}

function noProviderCall() {
  expect(sendMail).not.toHaveBeenCalled();
}

function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
}

describe("core template replacement", () => {
  beforeEach(async () => {
    envMock.MAIL_PROVIDER = undefined;
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
    registry.config = {};
    registry.moduleJobs.splice(0, registry.moduleJobs.length);
    registry.jobRuntimes.splice(0, registry.jobRuntimes.length);
    runtimeEntries = [];
    sendMail.mockReset();
    info.mockReset();
    error.mockReset();
    warn.mockReset();
    capture = null;
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    testing = await import("@/shared/lib/mail/testing");
    emails = await import("@/shared/lib/mail/emails");
    override = await import("@/shared/lib/mail/override");
    ({ impersonationNoticeEmail: notice } =
      await import("@/features/users/emails/impersonation-notice"));
  });

  afterEach(() => {
    capture?.restore();
  });

  describe("overrideEmail", () => {
    it("keeps the id, the props schema, the messages and sensitive of the original", () => {
      const replacement = customReset();

      expect(replacement.id).toBe("auth.password-reset");
      expect(replacement.props).toBe(emails.passwordResetEmail.props);
      expect(replacement.messages).toBe(emails.passwordResetEmail.messages);
      expect(replacement.sensitive).toBe(true);
    });

    it("keeps a non-sensitive original non-sensitive", () => {
      const replacement = mail.overrideEmail(notice, {
        subject: () => "S",
        render: () => <p>B</p>,
      });

      expect(replacement.id).toBe("users.impersonation-notice");
      expect(replacement.sensitive ?? false).toBe(false);
    });

    it("is the same function the library exports", () => {
      expect(override.overrideEmail).toBe(mail.overrideEmail);
    });
  });

  describe("resolveTemplate", () => {
    it("returns the original when the config has no override", async () => {
      expect(
        await override.resolveTemplate(emails.passwordResetEmail, {}),
      ).toBe(emails.passwordResetEmail);
    });

    it("returns the original when the override is null", async () => {
      expect(
        await override.resolveTemplate(emails.passwordResetEmail, {
          modules: { auth: { emails: { "auth.password-reset": null } } },
        }),
      ).toBe(emails.passwordResetEmail);
    });

    it("loads the replacement from the module that owns the id", async () => {
      const replacement = customReset();

      const resolved = await override.resolveTemplate(
        emails.passwordResetEmail,
        configure("auth", "auth.password-reset", replacement) as never,
      );

      expect(resolved).toBe(replacement);
    });

    it("ignores an override registered under another module", async () => {
      const resolved = await override.resolveTemplate(
        emails.passwordResetEmail,
        configure("users", "auth.password-reset", customReset()) as never,
      );

      expect(resolved).toBe(emails.passwordResetEmail);
    });
  });

  describe("through sendEmail", () => {
    it("renders the replacement and keeps the template id and sensitivity", async () => {
      registry.config = configure("auth", "auth.password-reset", customReset());
      capture = testing.captureMail();

      const result = await mail.sendEmail({
        template: emails.passwordResetEmail,
        to: "ann@example.com",
        props: { resetUrl: RESET_URL },
        locale: "en",
      });

      expect(result.ok).toBe(true);
      expect(capture.sent[0]).toMatchObject({
        subject: "Custom reset",
        templateId: "auth.password-reset",
        sensitive: true,
        delivery: "direct",
      });
      expect(capture.sent[0]?.html).toContain("Custom body");
      expect(capture.sent[0]?.html).not.toContain("Reset password");
    });

    it("delivers the replacement directly when a job runtime is available", async () => {
      await installMemoryRuntime();
      registry.config = configure("auth", "auth.password-reset", customReset());
      capture = testing.captureMail();

      await mail.sendEmail({
        template: emails.passwordResetEmail,
        to: "ann@example.com",
        props: { resetUrl: RESET_URL },
        locale: "en",
      });

      expect(capture.sent[0]?.delivery).toBe("direct");
      expect(runtimeEntries).toEqual([]);
    });

    it("renders the original template when no override is configured", async () => {
      capture = testing.captureMail();

      await mail.sendEmail({
        template: emails.passwordResetEmail,
        to: "ann@example.com",
        props: { resetUrl: RESET_URL },
        locale: "en",
      });

      expect(capture.sent[0]?.subject).toBe("Reset your password");
    });

    it("rejects with MailOptionsError naming the template when the replacement has another id", async () => {
      registry.config = configure(
        "auth",
        "auth.password-reset",
        emails.welcomeSetPasswordEmail,
      );

      const thrown = await rejection(
        mail.sendEmail({
          template: emails.passwordResetEmail,
          to: "ann@example.com",
          props: { resetUrl: RESET_URL },
          locale: "en",
        }),
      );

      expect(thrown).toBeInstanceOf(mail.MailOptionsError);
      expect((thrown as Error).message).toContain("auth.password-reset");
      noProviderCall();
    });

    it("keeps a sensitive original sensitive when the replacement says sensitive false", async () => {
      registry.config = configure("auth", "auth.password-reset", {
        ...customReset(),
        sensitive: false,
      });
      capture = testing.captureMail();

      await mail.sendEmail({
        template: emails.passwordResetEmail,
        to: "ann@example.com",
        props: { resetUrl: RESET_URL },
        locale: "en",
      });

      expect(capture.sent[0]?.sensitive).toBe(true);
    });

    it("makes a non-sensitive original sensitive when the replacement is sensitive", async () => {
      await installMemoryRuntime();
      registry.config = configure("users", "users.impersonation-notice", {
        ...mail.overrideEmail(notice, {
          subject: () => "Notice",
          render: () => <p>Notice body</p>,
        }),
        sensitive: true,
      });
      capture = testing.captureMail();

      await mail.sendEmail({
        template: notice,
        to: "ann@example.com",
        props: {
          organizationName: "Acme",
          startedAt: "10:00",
          latestEndAt: "10:30",
          actor: "service-team",
        },
        locale: "en",
        organizationId: "org-a",
      });

      expect(capture.sent[0]?.sensitive).toBe(true);
      expect(capture.sent[0]?.delivery).toBe("direct");
      expect(runtimeEntries).toEqual([]);
    });

    it("validates props with the original schema when a replacement is installed", async () => {
      registry.config = configure("auth", "auth.password-reset", customReset());

      const thrown = await rejection(
        mail.sendEmail({
          template: emails.passwordResetEmail,
          to: "ann@example.com",
          props: { resetUrl: "not-a-url" },
          locale: "en",
        }),
      );

      expect(thrown).toBeInstanceOf(mail.MailPropsError);
      noProviderCall();
    });

    it("does not let a replacement with a looser schema accept invalid props", async () => {
      registry.config = configure("auth", "auth.password-reset", {
        ...customReset(),
        props: z.object({ resetUrl: z.string() }),
      });

      const thrown = await rejection(
        mail.sendEmail({
          template: emails.passwordResetEmail,
          to: "ann@example.com",
          props: { resetUrl: "not-a-url" },
          locale: "en",
        }),
      );

      expect(thrown).toBeInstanceOf(mail.MailPropsError);
    });

    it("rejects props the original schema refuses even when the replacement needs none", async () => {
      registry.config = configure("auth", "auth.password-reset", {
        ...customReset(),
        props: z.object({}),
      });

      const thrown = await rejection(
        mail.sendEmail({
          template: emails.passwordResetEmail,
          to: "ann@example.com",
          props: {},
          locale: "en",
        } as never),
      );

      expect(thrown).toBeInstanceOf(mail.MailPropsError);
    });
  });

  describe("resolveTemplate with a malformed replacement", () => {
    const valid = {
      id: "auth.password-reset",
      subject: () => "S",
      render: () => <p>B</p>,
    };

    it.each([
      ["null", null],
      ["a string", "auth.password-reset"],
      ["a number", 42],
      ["undefined", undefined],
      [
        "an object without id",
        { subject: valid.subject, render: valid.render },
      ],
      ["an object with a numeric id", { ...valid, id: 5 }],
      ["an object without subject", { id: valid.id, render: valid.render }],
      ["an object with a string subject", { ...valid, subject: "S" }],
      ["an object without render", { id: valid.id, subject: valid.subject }],
      ["an object with a string render", { ...valid, render: "<p>B</p>" }],
    ])(
      "rejects with MailOptionsError when the default export is %s",
      async (_label, definition) => {
        const thrown = await rejection(
          override.resolveTemplate(
            emails.passwordResetEmail,
            configure("auth", "auth.password-reset", definition) as never,
          ),
        );

        expect(thrown).toBeInstanceOf(mail.MailOptionsError);
        expect((thrown as Error).message).toContain("auth.password-reset");
      },
    );

    it("rejects with MailOptionsError through sendEmail and calls no provider", async () => {
      registry.config = configure("auth", "auth.password-reset", null);

      const thrown = await rejection(
        mail.sendEmail({
          template: emails.passwordResetEmail,
          to: "ann@example.com",
          props: { resetUrl: RESET_URL },
          locale: "en",
        }),
      );

      expect(thrown).toBeInstanceOf(mail.MailOptionsError);
      noProviderCall();
    });

    it("accepts a minimal replacement with a matching id, a subject and a render", async () => {
      const resolved = await override.resolveTemplate(
        emails.passwordResetEmail,
        configure("auth", "auth.password-reset", valid) as never,
      );

      expect(resolved).toBe(valid);
    });
  });

  describe("resolveTemplate when the owner module has no emails config", () => {
    it("returns the original when the owner module config has no emails key", async () => {
      expect(
        await override.resolveTemplate(emails.passwordResetEmail, {
          modules: { auth: {} },
        } as never),
      ).toBe(emails.passwordResetEmail);
    });

    it("returns the original when the owner module config is empty beside another module with emails", async () => {
      expect(
        await override.resolveTemplate(emails.passwordResetEmail, {
          modules: {
            auth: {},
            users: {
              emails: {
                "auth.password-reset": {
                  replace: async () => ({ default: customReset() }),
                },
              },
            },
          },
        } as never),
      ).toBe(emails.passwordResetEmail);
    });

    it("returns the original when the config has an empty modules map", async () => {
      expect(
        await override.resolveTemplate(emails.passwordResetEmail, {
          modules: {},
        } as never),
      ).toBe(emails.passwordResetEmail);
    });
  });

  describe("overrideEmail text part", () => {
    it("keeps the text part on the result", () => {
      const text = () => "Plain custom body";

      const replacement = mail.overrideEmail(emails.passwordResetEmail, {
        subject: () => "S",
        render: () => <p>B</p>,
        text,
      });

      expect(replacement.text).toBe(text);
    });

    it("leaves the text part undefined when none is given", () => {
      const replacement = mail.overrideEmail(emails.passwordResetEmail, {
        subject: () => "S",
        render: () => <p>B</p>,
      });

      expect(replacement.text).toBeUndefined();
    });

    it("uses the replacement subject and render parts", () => {
      const subject = () => "Subject part";
      const render = () => <p>Render part</p>;

      const replacement = mail.overrideEmail(emails.passwordResetEmail, {
        subject,
        render,
      });

      expect(replacement.subject).toBe(subject);
      expect(replacement.render).toBe(render);
    });
  });
});
