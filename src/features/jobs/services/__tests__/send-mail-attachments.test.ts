// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const read = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  MAIL_PROVIDER: undefined as string | undefined,
  SMTP_URL: undefined as string | undefined,
  SMTP_HOST: undefined as string | undefined,
  SMTP_PORT: 587,
  SMTP_USER: undefined as string | undefined,
  SMTP_PASS: undefined as string | undefined,
  SMTP_SECURE: false,
  EMAIL_FROM: "Gato Project <noreply@example.com>",
  TARGET_ENV: "test" as string,
  MAIL_MAX_MESSAGE_BYTES: 10485760,
}));
const registry = vi.hoisted(() => ({
  moduleMailAttachmentSources: [] as unknown[],
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server-registry.generated", () => ({
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  get moduleMailAttachmentSources() {
    return registry.moduleMailAttachmentSources;
  },
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

type RunSendMail = typeof import("../send-mail-job").runSendMail;
type JobsLib = typeof import("@/shared/lib/jobs");

let runSendMail: RunSendMail;
let JobFailure: JobsLib["JobFailure"];

const REFERENCE = {
  filename: "invoice-42.pdf",
  contentType: "application/pdf",
  source: "storage",
  key: "orgs/org-a/invoices/42.pdf",
  organizationId: "org-a",
};

const PAYLOAD = {
  to: "ann@example.com",
  subject: "Hello Ann",
  html: "<p>Hello Ann</p>",
  text: "Hello Ann",
  attachments: [REFERENCE],
};

const ORG_A = { organizationId: "org-a" };

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const outcome = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(outcome).toBeInstanceOf(Error);
  return outcome as Error;
}

async function expectNonRetryable(promise: Promise<unknown>, code: string) {
  const failure = await rejection(promise);
  expect(failure).toBeInstanceOf(JobFailure);
  expect((failure as InstanceType<typeof JobFailure>).retryable).toBe(false);
  expect(failure.message).toContain(code);
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = undefined;
  envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  envMock.MAIL_MAX_MESSAGE_BYTES = 10485760;
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  read.mockReset();
  read.mockResolvedValue(new Uint8Array(1000).fill(7));
  vi.resetModules();
  ({ runSendMail } = await import("../send-mail-job"));
  ({ JobFailure } = await import("@/shared/lib/jobs"));
  const { defineMailAttachmentSource } =
    await import("@/shared/lib/mail/attachment-sources");
  registry.moduleMailAttachmentSources.splice(
    0,
    registry.moduleMailAttachmentSources.length,
    { module: "storage", value: defineMailAttachmentSource({ read }) },
  );
});

describe("runSendMail with attachment references", () => {
  it("resolves the references in the worker and delivers the bytes", async () => {
    await runSendMail(PAYLOAD, ORG_A as never);

    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(REFERENCE, "org-a", {
      maxBytes: 10485735,
    });
    const attachments = sendMail.mock.calls[0]?.[0].attachments;
    expect(attachments).toHaveLength(1);
    expect(attachments[0].filename).toBe("invoice-42.pdf");
    expect(attachments[0].contentType).toBe("application/pdf");
    expect(Buffer.isBuffer(attachments[0].content)).toBe(true);
    expect(attachments[0].content.length).toBe(1000);
  });

  it("delivers a payload without attachments exactly as before", async () => {
    const plain = {
      to: PAYLOAD.to,
      subject: PAYLOAD.subject,
      html: PAYLOAD.html,
      text: PAYLOAD.text,
    };

    await runSendMail(plain, ORG_A as never);

    expect(read).not.toHaveBeenCalled();
    expect(sendMail.mock.calls[0]?.[0].attachments).toBeUndefined();
  });

  it("fails for good with mail.attachment-forbidden for another organization and never reads", async () => {
    await expectNonRetryable(
      runSendMail(
        {
          ...PAYLOAD,
          attachments: [{ ...REFERENCE, organizationId: "org-b" }],
        },
        ORG_A as never,
      ),
      "mail.attachment-forbidden",
    );
    expect(read).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails for good when a system job carries a reference with an organization", async () => {
    await expectNonRetryable(
      runSendMail(PAYLOAD, {} as never),
      "mail.attachment-forbidden",
    );
    expect(read).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails for good with mail.attachment-forbidden when the source reports a forbidden key", async () => {
    const { MailAttachmentForbiddenError } =
      await import("@/shared/lib/mail/attachment-sources");
    read.mockRejectedValue(new MailAttachmentForbiddenError());

    await expectNonRetryable(
      runSendMail(PAYLOAD, ORG_A as never),
      "mail.attachment-forbidden",
    );
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails for good with mail.attachment-not-found when the object is gone", async () => {
    read.mockResolvedValue(null);

    await expectNonRetryable(
      runSendMail(PAYLOAD, ORG_A as never),
      "mail.attachment-not-found",
    );
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails for good with mail.attachments-unsupported for an unknown source", async () => {
    await expectNonRetryable(
      runSendMail(
        { ...PAYLOAD, attachments: [{ ...REFERENCE, source: "unknown" }] },
        ORG_A as never,
      ),
      "mail.attachments-unsupported",
    );
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails for good with mail.attachment-type for a type that is not allowed", async () => {
    await expectNonRetryable(
      runSendMail(
        {
          ...PAYLOAD,
          attachments: [{ ...REFERENCE, contentType: "text/html" }],
        },
        ORG_A as never,
      ),
      "mail.attachment-type",
    );
    expect(read).not.toHaveBeenCalled();
  });

  it("keeps an unexpected source error retryable", async () => {
    read.mockRejectedValue(new Error("storage unreachable"));

    const failure = await rejection(runSendMail(PAYLOAD, ORG_A as never));

    expect(failure).not.toBeInstanceOf(JobFailure);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails for good with mail.too-large and never reads the third reference", async () => {
    envMock.MAIL_MAX_MESSAGE_BYTES = 10000;
    read.mockResolvedValue(new Uint8Array(4000));

    await expectNonRetryable(
      runSendMail(
        {
          ...PAYLOAD,
          html: "h".repeat(1500),
          text: "t".repeat(1500),
          attachments: [
            { ...REFERENCE, filename: "a.pdf" },
            { ...REFERENCE, filename: "b.pdf" },
            { ...REFERENCE, filename: "c.pdf" },
          ],
        },
        ORG_A as never,
      ),
      "mail.too-large",
    );
    expect(read).toHaveBeenCalledTimes(2);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("fails for good with mail.too-large when the source refuses an oversized object", async () => {
    const { MailAttachmentTooLargeError } =
      await import("@/shared/lib/mail/attachment-sources");
    read.mockRejectedValue(new MailAttachmentTooLargeError());

    await expectNonRetryable(
      runSendMail(PAYLOAD, ORG_A as never),
      "mail.too-large",
    );
  });

  it("keeps a read failure retryable and does not put its message in a non-retryable failure", async () => {
    read.mockRejectedValue(new Error("ENOENT /var/data/secret/path"));

    const failure = await rejection(runSendMail(PAYLOAD, ORG_A as never));

    expect(
      failure instanceof JobFailure &&
        (failure as InstanceType<typeof JobFailure>).retryable === false,
    ).toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });

  describe("with MAIL_MAX_MESSAGE_BYTES of 10000 and html and text of 1,000 bytes each", () => {
    const body = { html: "h".repeat(1000), text: "t".repeat(1000) };

    beforeEach(() => {
      envMock.MAIL_MAX_MESSAGE_BYTES = 10000;
    });

    it("fails for good with mail.too-large when the resolved total is 10,001 bytes", async () => {
      read.mockResolvedValue(new Uint8Array(8001));

      await expectNonRetryable(
        runSendMail({ ...PAYLOAD, ...body }, ORG_A as never),
        "mail.too-large",
      );
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("delivers when the resolved total is exactly 10,000 bytes", async () => {
      read.mockResolvedValue(new Uint8Array(8000));

      await runSendMail({ ...PAYLOAD, ...body }, ORG_A as never);

      expect(sendMail).toHaveBeenCalledTimes(1);
    });
  });
});

describe("runSendMail read failures", () => {
  it("rethrows a plain Error with the code and the error name, not its message", async () => {
    read.mockRejectedValue(new Error("/var/data/x"));

    const failure = await rejection(runSendMail(PAYLOAD, ORG_A as never));

    expect(failure.message).toBe("mail.attachment-read-failed (Error)");
    expect(failure.message).not.toContain("/var/data/x");
    expect(
      failure instanceof JobFailure &&
        (failure as InstanceType<typeof JobFailure>).retryable === false,
    ).toBe(false);
  });

  it("names a thrown non-Error value as unknown", async () => {
    read.mockRejectedValue("/var/data/x");

    const failure = await rejection(runSendMail(PAYLOAD, ORG_A as never));

    expect(failure.message).toBe("mail.attachment-read-failed (unknown)");
  });
});
