// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { z } from "zod";
import {
  installDevtoolsSink,
  removeDevtoolsSink,
} from "@/shared/lib/devtools/probe";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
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
  moduleJobs: [] as unknown[],
  jobRuntimes: [] as unknown[],
  moduleMailAttachmentSources: [] as unknown[],
}));

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({ env: envMock }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  get moduleJobs() {
    return registry.moduleJobs;
  },
  moduleSchedules: [],
  get jobRuntimes() {
    return registry.jobRuntimes;
  },
  get moduleMailAttachmentSources() {
    return registry.moduleMailAttachmentSources;
  },
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Sources = typeof import("@/shared/lib/mail/attachment-sources");
type JobsLib = typeof import("@/shared/lib/jobs");
type MemoryRuntime = ReturnType<
  (typeof import("@/shared/lib/jobs/testing"))["createMemoryJobRuntime"]
>;

let mail: Mail;
let testing: Testing;
let sources: Sources;
let runtime: MemoryRuntime;
let active: ReturnType<Testing["captureMail"]> | null;

const PDF_BYTES = new Uint8Array(1000).fill(7);
const REFERENCE = {
  filename: "invoice-42.pdf",
  contentType: "application/pdf",
  source: "storage",
  key: "orgs/org-a/invoices/42.pdf",
  organizationId: "org-a",
};

function bytes(length: number): Uint8Array {
  return new Uint8Array(length).fill(1);
}

function inMemory(
  length: number,
  filename = "invoice-42.pdf",
  contentType = "application/pdf",
) {
  return { filename, contentType, content: bytes(length) };
}

function sendRaw(extra: Record<string, unknown> = {}) {
  return mail.sendEmail({
    subject: "Invoice",
    trustedHtml: "<p>Invoice</p>",
    text: "Invoice",
    to: "ann@example.com",
    ...extra,
  } as never);
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  const outcome = await promise.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  expect(outcome).toBeInstanceOf(Error);
  return outcome as Error;
}

async function installMemoryRuntime(): Promise<void> {
  const payload = z.object({
    to: z.string(),
    subject: z.string(),
    html: z.string(),
    text: z.string(),
    templateId: z.string().optional(),
    attachments: z
      .array(
        z.object({
          filename: z.string(),
          contentType: z.string(),
          source: z.string(),
          key: z.string(),
          organizationId: z.string().nullable(),
        }),
      )
      .optional(),
  });
  const jobs = {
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
  };
  const modules = [{ module: "jobs", value: jobs }];
  const jobsLib: JobsLib = await import("@/shared/lib/jobs");
  const jobRegistry = jobsLib.createJobRegistry({
    jobs: modules as never,
    schedules: [],
  });
  runtime = (await import("@/shared/lib/jobs/testing")).createMemoryJobRuntime({
    registry: jobRegistry,
  });
  registry.moduleJobs.splice(0, registry.moduleJobs.length, ...modules);
  registry.jobRuntimes.splice(0, registry.jobRuntimes.length, {
    via: "outbox" as const,
    enqueue: runtime.enqueue,
  });
}

function registerStorageSource(): void {
  registry.moduleMailAttachmentSources.splice(
    0,
    registry.moduleMailAttachmentSources.length,
    {
      module: "storage",
      value: sources.defineMailAttachmentSource({ read }),
    },
  );
}

beforeEach(async () => {
  envMock.MAIL_PROVIDER = undefined;
  envMock.SMTP_URL = "smtp://127.0.0.1:1025";
  envMock.SMTP_HOST = undefined;
  envMock.TARGET_ENV = "test";
  envMock.MAIL_MAX_MESSAGE_BYTES = 10485760;
  sendMail.mockReset();
  sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
  info.mockReset();
  error.mockReset();
  warn.mockReset();
  read.mockReset();
  read.mockResolvedValue(PDF_BYTES);
  registry.moduleMailAttachmentSources.splice(0);
  vi.resetModules();
  active = null;
  mail = await import("@/shared/lib/mail");
  testing = await import("@/shared/lib/mail/testing");
  sources = await import("@/shared/lib/mail/attachment-sources");
  await installMemoryRuntime();
  registerStorageSource();
});

afterEach(() => {
  active?.restore();
  removeDevtoolsSink();
});

describe("in-memory attachments", () => {
  it("hands the bytes to SMTP as a Buffer with filename and content type", async () => {
    const result = await sendRaw({
      attachments: [
        {
          filename: "invoice-42.pdf",
          contentType: "application/pdf",
          content: PDF_BYTES,
        },
      ],
    });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    const attachments = sendMail.mock.calls[0]?.[0].attachments;
    expect(attachments).toHaveLength(1);
    expect(Object.keys(attachments[0]).sort()).toEqual([
      "content",
      "contentType",
      "filename",
    ]);
    expect(attachments[0].filename).toBe("invoice-42.pdf");
    expect(attachments[0].contentType).toBe("application/pdf");
    expect(Buffer.isBuffer(attachments[0].content)).toBe(true);
    expect(attachments[0].content.length).toBe(1000);
    expect(attachments[0].content.every((byte: number) => byte === 7)).toBe(
      true,
    );
  });

  it("hands the bytes to a module transport with filename and content type", async () => {
    const transportSend = vi.fn();
    transportSend.mockResolvedValue({ id: "rec-1" });
    const transport = testing.useMailTransport({
      id: "rec",
      send: transportSend,
    });

    try {
      await sendRaw({ attachments: [inMemory(1000)] });
    } finally {
      transport.restore();
    }

    const attachments = transportSend.mock.calls[0]?.[0].attachments;
    expect(attachments).toHaveLength(1);
    expect(Object.keys(attachments[0]).sort()).toEqual([
      "content",
      "contentType",
      "filename",
    ]);
    expect(attachments[0].filename).toBe("invoice-42.pdf");
    expect(attachments[0].contentType).toBe("application/pdf");
    expect(attachments[0].content).toBeInstanceOf(Uint8Array);
    expect(attachments[0].content.length).toBe(1000);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends no attachment part when none are given", async () => {
    await sendRaw();

    expect(sendMail.mock.calls[0]?.[0].attachments ?? []).toEqual([]);
  });

  it("delivers directly under auto even though a job runtime is available", async () => {
    const result = await sendRaw({ attachments: [inMemory(1000)] });

    expect(result).toEqual({
      ok: true,
      queued: false,
      id: "<smtp-1@example.com>",
    });
    expect(runtime.entries).toEqual([]);
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it("records a direct entry under the capture helper", async () => {
    active = testing.captureMail();

    await sendRaw({ attachments: [inMemory(1000)] });

    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]?.delivery).toBe("direct");
    expect(runtime.entries).toEqual([]);
  });

  it("rejects with MailOptionsError when delivery is queued, with no entry and no send", async () => {
    active = testing.captureMail();

    const thrown = await rejection(
      sendRaw({ delivery: "queued", attachments: [inMemory(1000)] }),
    );

    expect(thrown.name).toBe("MailOptionsError");
    expect(thrown.message).toBe(
      "In-memory attachments are never queued; use a source reference",
    );
    expect(active.sent).toEqual([]);
    expect(runtime.entries).toEqual([]);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("rejects a queued message that mixes bytes with a reference", async () => {
    const thrown = await rejection(
      sendRaw({
        delivery: "queued",
        organizationId: "org-a",
        attachments: [inMemory(10), REFERENCE],
      }),
    );

    expect(thrown.name).toBe("MailOptionsError");
    expect(runtime.entries).toEqual([]);
  });
});

describe("attachment type and filename", () => {
  it.each(["text/html", "image/svg+xml", "application/x-msdownload"])(
    "refuses type %s with mail.attachment-type and sends nothing",
    async (contentType) => {
      const result = await sendRaw({
        attachments: [inMemory(10, "invoice.pdf", contentType)],
      });

      expect(result).toEqual({ ok: false, code: "mail.attachment-type" });
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it("refuses application/pdf with the extension exe", async () => {
    const result = await sendRaw({
      attachments: [inMemory(10, "invoice.exe")],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-type" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("accepts an upper-case extension", async () => {
    const result = await sendRaw({
      attachments: [inMemory(10, "invoice.PDF")],
    });

    expect(result).toMatchObject({ ok: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
  });

  it.each(["a\r\nb.pdf", "../x.pdf", "dir/x.pdf", "dir\\x.pdf", ""])(
    "refuses filename %j with mail.invalid-header",
    async (filename) => {
      const result = await sendRaw({
        attachments: [inMemory(10, filename)],
      });

      expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
      expect(sendMail).not.toHaveBeenCalled();
    },
  );

  it("accepts a filename of 255 characters", async () => {
    const result = await sendRaw({
      attachments: [inMemory(10, `${"a".repeat(251)}.pdf`)],
    });

    expect(result).toMatchObject({ ok: true });
  });

  it("refuses a filename of 256 characters with mail.invalid-header", async () => {
    const result = await sendRaw({
      attachments: [inMemory(10, `${"a".repeat(252)}.pdf`)],
    });

    expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("does not read the source for a reference with a refused type", async () => {
    const result = await sendRaw({
      organizationId: "org-a",
      attachments: [{ ...REFERENCE, contentType: "text/html" }],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-type" });
    expect(read).not.toHaveBeenCalled();
  });
});

describe("attachment count and message size", () => {
  it("sends with 10 attachments", async () => {
    const result = await sendRaw({
      attachments: Array.from({ length: 10 }, () => inMemory(10)),
    });

    expect(result).toMatchObject({ ok: true });
    expect(sendMail.mock.calls[0]?.[0].attachments).toHaveLength(10);
  });

  it("refuses 11 attachments with mail.too-large", async () => {
    const result = await sendRaw({
      attachments: Array.from({ length: 11 }, () => inMemory(10)),
    });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses 11 references with mail.too-large before reading any", async () => {
    const result = await sendRaw({
      organizationId: "org-a",
      attachments: Array.from({ length: 11 }, () => REFERENCE),
    });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(read).not.toHaveBeenCalled();
  });

  describe("with MAIL_MAX_MESSAGE_BYTES of 10000 and html and text of 1,000 bytes each", () => {
    const body = { trustedHtml: "h".repeat(1000), text: "t".repeat(1000) };

    beforeEach(() => {
      envMock.MAIL_MAX_MESSAGE_BYTES = 10000;
    });

    it("refuses a total of 10,001 bytes before any provider call", async () => {
      const result = await sendRaw({
        ...body,
        attachments: [inMemory(8001)],
      });

      expect(result).toEqual({ ok: false, code: "mail.too-large" });
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("sends a total of exactly 10,000 bytes", async () => {
      const result = await sendRaw({
        ...body,
        attachments: [inMemory(8000)],
      });

      expect(result).toMatchObject({ ok: true });
      expect(sendMail).toHaveBeenCalledTimes(1);
    });

    it("sends a total of 9,999 bytes", async () => {
      const result = await sendRaw({
        ...body,
        attachments: [inMemory(7999)],
      });

      expect(result).toMatchObject({ ok: true });
    });

    it("sums several attachments", async () => {
      const result = await sendRaw({
        ...body,
        attachments: [inMemory(4000), inMemory(4001)],
      });

      expect(result).toEqual({ ok: false, code: "mail.too-large" });
    });

    it("counts the bytes a reference resolves to", async () => {
      read.mockResolvedValue(bytes(8001));

      const result = await sendRaw({
        ...body,
        delivery: "direct",
        organizationId: "org-a",
        attachments: [REFERENCE],
      });

      expect(result).toEqual({ ok: false, code: "mail.too-large" });
      expect(sendMail).not.toHaveBeenCalled();
    });

    it("counts html and text as UTF-8 bytes", async () => {
      const result = await sendRaw({
        trustedHtml: "ą".repeat(1000),
        text: "t".repeat(1000),
        attachments: [inMemory(7001)],
      });

      expect(result).toEqual({ ok: false, code: "mail.too-large" });
    });

    it("accepts html and text of 3,000 UTF-8 bytes with a 7,000-byte attachment", async () => {
      const result = await sendRaw({
        trustedHtml: "ą".repeat(1000),
        text: "t".repeat(1000),
        attachments: [inMemory(7000)],
      });

      expect(result).toMatchObject({ ok: true });
    });
  });
});

describe("attachments by reference", () => {
  it("reads the bytes from the source with the reference and the organization and sends them", async () => {
    const result = await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toMatchObject({ ok: true, queued: false });
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(REFERENCE, "org-a", {
      maxBytes: 10485739,
    });
    const attachments = sendMail.mock.calls[0]?.[0].attachments;
    expect(attachments).toHaveLength(1);
    expect(attachments[0].filename).toBe("invoice-42.pdf");
    expect(attachments[0].contentType).toBe("application/pdf");
    expect(attachments[0].content.length).toBe(1000);
  });

  it("refuses a reference of another organization with mail.attachment-forbidden and never reads", async () => {
    const result = await sendRaw({
      organizationId: "org-a",
      attachments: [{ ...REFERENCE, organizationId: "org-b" }],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-forbidden" });
    expect(read).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses a reference with an organization on a message without one", async () => {
    const result = await sendRaw({ attachments: [REFERENCE] });

    expect(result).toEqual({ ok: false, code: "mail.attachment-forbidden" });
    expect(read).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("refuses a global reference on a message for an organization", async () => {
    const result = await sendRaw({
      organizationId: "org-a",
      attachments: [{ ...REFERENCE, organizationId: null }],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-forbidden" });
    expect(read).not.toHaveBeenCalled();
  });

  it("resolves a global reference on a message without an organization", async () => {
    const result = await sendRaw({
      delivery: "direct",
      attachments: [{ ...REFERENCE, organizationId: null }],
    });

    expect(result).toMatchObject({ ok: true });
    expect(read).toHaveBeenCalledWith(
      { ...REFERENCE, organizationId: null },
      null,
      { maxBytes: 10485739 },
    );
  });

  it("refuses when any one reference of several belongs to another organization", async () => {
    const result = await sendRaw({
      organizationId: "org-a",
      attachments: [REFERENCE, { ...REFERENCE, organizationId: "org-b" }],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-forbidden" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("maps a MailAttachmentForbiddenError from the source to mail.attachment-forbidden", async () => {
    read.mockRejectedValue(new sources.MailAttachmentForbiddenError());

    const result = await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [{ ...REFERENCE, key: "../org-b/secret.pdf" }],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-forbidden" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("returns mail.attachment-not-found when the source has no object", async () => {
    read.mockResolvedValue(null);

    const result = await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-not-found" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("returns mail.attachments-unsupported for an unknown source", async () => {
    const result = await sendRaw({
      organizationId: "org-a",
      attachments: [{ ...REFERENCE, source: "unknown" }],
    });

    expect(result).toEqual({
      ok: false,
      code: "mail.attachments-unsupported",
    });
    expect(read).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("returns mail.attachments-unsupported when no source is registered", async () => {
    registry.moduleMailAttachmentSources.splice(0);

    const result = await sendRaw({
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({
      ok: false,
      code: "mail.attachments-unsupported",
    });
  });

  it("does not need a source for in-memory attachments", async () => {
    registry.moduleMailAttachmentSources.splice(0);

    const result = await sendRaw({ attachments: [inMemory(10)] });

    expect(result).toMatchObject({ ok: true });
  });
});

describe("attachment budget by reference", () => {
  const body = { trustedHtml: "h".repeat(1500), text: "t".repeat(1500) };

  beforeEach(() => {
    envMock.MAIL_MAX_MESSAGE_BYTES = 10000;
    read.mockResolvedValue(new Uint8Array(4000));
  });

  it("stops before reading the third reference and refuses with mail.too-large", async () => {
    const result = await sendRaw({
      ...body,
      delivery: "direct",
      organizationId: "org-a",
      attachments: [
        { ...REFERENCE, filename: "a.pdf" },
        { ...REFERENCE, filename: "b.pdf" },
        { ...REFERENCE, filename: "c.pdf" },
      ],
    });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(read).toHaveBeenCalledTimes(2);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("gives the source the limit minus html and text as its budget", async () => {
    await sendRaw({
      ...body,
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(read).toHaveBeenCalledWith(REFERENCE, "org-a", {
      maxBytes: 7000,
    });
  });

  it("maps a source that refuses an oversized object to mail.too-large", async () => {
    read.mockRejectedValue(new sources.MailAttachmentTooLargeError());

    const result = await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("attachment read failures", () => {
  const SECRET_PATH = "/var/data/secret/path";

  beforeEach(() => {
    read.mockRejectedValue(new Error(`ENOENT: open '${SECRET_PATH}/x.pdf'`));
  });

  it("returns mail.attachment-read-failed instead of throwing on direct delivery", async () => {
    const result = await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-read-failed" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("records the failure in the capture entry", async () => {
    active = testing.captureMail();

    await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]?.error).toBe("mail.attachment-read-failed");
  });

  it("does not leak the raw error message to the result or the logger", async () => {
    const result = await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(JSON.stringify(result)).not.toContain(SECRET_PATH);
    const logged = JSON.stringify([
      info.mock.calls,
      error.mock.calls,
      warn.mock.calls,
      debug.mock.calls,
    ]);
    expect(logged).not.toContain(SECRET_PATH);
  });
});

describe("sensitive mail observation", () => {
  it("records no attachments in the capture entry", async () => {
    active = testing.captureMail();

    await sendRaw({ sensitive: true, attachments: [inMemory(100)] });

    expect(active.sent).toHaveLength(1);
    expect(active.sent[0]?.attachments).toEqual([]);
    expect(JSON.stringify(active.sent[0])).not.toContain("invoice-42.pdf");
  });

  it("records no attachments in the dev console entry", async () => {
    const record = vi.fn();
    installDevtoolsSink({ record }, vi.fn());

    await sendRaw({ sensitive: true, attachments: [inMemory(100)] });

    expect(record.mock.calls[0]?.[1].attachments).toEqual([]);
    expect(JSON.stringify(record.mock.calls)).not.toContain("invoice-42.pdf");
  });

  it("still delivers the attachment to the provider", async () => {
    await sendRaw({ sensitive: true, attachments: [inMemory(100)] });

    expect(sendMail.mock.calls[0]?.[0].attachments).toHaveLength(1);
  });
});

describe("filename spoofing", () => {
  it("refuses a right-to-left override in the filename", async () => {
    const result = await sendRaw({
      attachments: [inMemory(10, "x\u202Etxt.pdf")],
    });

    expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("queued delivery of references", () => {
  it("queues references only, never bytes, and reads nothing at enqueue time", async () => {
    const result = await sendRaw({
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    expect(runtime.entries).toHaveLength(1);
    expect(runtime.entries[0]?.job).toBe("jobs.send-mail");
    const payload = JSON.parse(
      JSON.stringify(runtime.entries[0]?.envelope.payload),
    );
    expect(payload.attachments).toEqual([
      {
        filename: "invoice-42.pdf",
        contentType: "application/pdf",
        source: "storage",
        key: "orgs/org-a/invoices/42.pdf",
        organizationId: "org-a",
      },
    ]);
    expect(
      Buffer.byteLength(JSON.stringify(runtime.entries[0]?.envelope), "utf8"),
    ).toBeLessThan(2000);
    expect(read).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("queues an explicit queued delivery with references", async () => {
    const result = await sendRaw({
      delivery: "queued",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({ ok: true, queued: true, id: null });
  });

  it("refuses a reference of another organization at enqueue time with no entry", async () => {
    const result = await sendRaw({
      delivery: "queued",
      organizationId: "org-a",
      attachments: [{ ...REFERENCE, organizationId: "org-b" }],
    });

    expect(result).toEqual({ ok: false, code: "mail.attachment-forbidden" });
    expect(runtime.entries).toEqual([]);
  });

  it("refuses an unknown source at enqueue time with no entry", async () => {
    const result = await sendRaw({
      delivery: "queued",
      organizationId: "org-a",
      attachments: [{ ...REFERENCE, source: "unknown" }],
    });

    expect(result).toEqual({
      ok: false,
      code: "mail.attachments-unsupported",
    });
    expect(runtime.entries).toEqual([]);
  });
});

describe("observed attachments", () => {
  it("records filename and content type only in the capture entry", async () => {
    active = testing.captureMail();

    await sendRaw({ attachments: [inMemory(1000)] });

    expect(active.sent[0]?.attachments).toEqual([
      { filename: "invoice-42.pdf", contentType: "application/pdf" },
    ]);
  });

  it("records references by filename and content type without the key", async () => {
    active = testing.captureMail();

    await sendRaw({ organizationId: "org-a", attachments: [REFERENCE] });

    expect(active.sent[0]?.attachments).toEqual([
      { filename: "invoice-42.pdf", contentType: "application/pdf" },
    ]);
    expect(JSON.stringify(active.sent[0]?.attachments)).not.toContain(
      "invoices/42.pdf",
    );
  });

  it("feeds the dev console entry with filename and content type and no bytes", async () => {
    const record = vi.fn();
    installDevtoolsSink({ record }, vi.fn());

    await sendRaw({ attachments: [inMemory(1000)] });

    expect(record).toHaveBeenCalledTimes(1);
    const data = record.mock.calls[0]?.[1];
    expect(data.attachments).toEqual([
      { filename: "invoice-42.pdf", contentType: "application/pdf" },
    ]);
    expect(JSON.stringify(data).length).toBeLessThan(2000);
  });

  it("records an empty attachment list when none were given", async () => {
    const record = vi.fn();
    installDevtoolsSink({ record }, vi.fn());

    await sendRaw({ delivery: "direct" });

    expect(record.mock.calls[0]?.[1].attachments).toEqual([]);
  });
});

describe("public entry", () => {
  it("exposes defineMailAttachmentSource that returns the source it is given", () => {
    const source = { read };

    expect(mail.defineMailAttachmentSource(source)).toBe(source);
  });

  it("has the three new error codes with their message keys", () => {
    expect(mail.MAIL_ERROR_MESSAGE_KEYS).toMatchObject({
      "mail.attachment-not-found": "mail.errors.attachment-not-found",
      "mail.attachment-forbidden": "mail.errors.attachment-forbidden",
      "mail.attachment-type": "mail.errors.attachment-type",
    });
  });
});

describe("malformed attachments", () => {
  const reference = REFERENCE;
  const valid = inMemory(10);

  it.each([
    ["a string", "a.pdf"],
    ["a number", 42],
    ["null", null],
    ["a missing filename", { ...valid, filename: undefined }],
    ["a missing contentType", { ...valid, contentType: undefined }],
    ["a reference without source", { ...reference, source: undefined }],
    ["a reference without key", { ...reference, key: undefined }],
    ["a numeric organizationId", { ...reference, organizationId: 5 }],
    ["content that is not a Uint8Array", { ...valid, content: [1, 2, 3] }],
  ])("throws MailOptionsError for %s", async (_label, attachment) => {
    const thrown = await rejection(sendRaw({ attachments: [attachment] }));

    expect(thrown.name).toBe("MailOptionsError");
    expect(thrown.message).toBe(
      "attachments take { filename, contentType, content } or a source reference",
    );
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("throws MailOptionsError when attachments is not an array", async () => {
    const thrown = await rejection(sendRaw({ attachments: "a.pdf" }));

    expect(thrown.name).toBe("MailOptionsError");
  });
});

describe("message budget", () => {
  beforeEach(() => {
    envMock.MAIL_MAX_MESSAGE_BYTES = 10000;
  });

  it("refuses html and text over the limit with a reference and never reads the source", async () => {
    const result = await sendRaw({
      trustedHtml: "h".repeat(6000),
      text: "t".repeat(6000),
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(read).not.toHaveBeenCalled();
  });

  it("refuses a 1-byte reference when html and text equal the limit", async () => {
    read.mockResolvedValue(new Uint8Array(1));

    const result = await sendRaw({
      trustedHtml: "h".repeat(5000),
      text: "t".repeat(5000),
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(result).toEqual({ ok: false, code: "mail.too-large" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends html and text equal to the limit when there are no attachments", async () => {
    const result = await sendRaw({
      trustedHtml: "h".repeat(5000),
      text: "t".repeat(5000),
      delivery: "direct",
    });

    expect(result).toMatchObject({ ok: true });
  });

  it("passes read the limit minus the UTF-8 bytes of multibyte html", async () => {
    await sendRaw({
      trustedHtml: "ą".repeat(1000),
      text: "t".repeat(500),
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(read).toHaveBeenCalledWith(REFERENCE, "org-a", { maxBytes: 7500 });
  });

  it("passes read the limit minus the UTF-8 bytes of multibyte text", async () => {
    await sendRaw({
      trustedHtml: "h".repeat(500),
      text: "ą".repeat(1000),
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(read).toHaveBeenCalledWith(REFERENCE, "org-a", { maxBytes: 7500 });
  });
});

describe("no attachments", () => {
  it.each([[undefined], [[]]])(
    "leaves the queued payload without an attachments key (%j)",
    async (attachments) => {
      await sendRaw({ organizationId: "org-a", attachments });

      expect(runtime.entries).toHaveLength(1);
      expect(runtime.entries[0]?.envelope.payload).not.toHaveProperty(
        "attachments",
      );
    },
  );

  it.each([[undefined], [[]]])(
    "leaves the capture entry without an attachments key (%j)",
    async (attachments) => {
      active = testing.captureMail();

      await sendRaw({ delivery: "direct", attachments });

      expect(active.sent[0]).not.toHaveProperty("attachments");
    },
  );
});

describe("attachment read failure logging", () => {
  const FAILURE_LINE = "[MAIL] Failed to read an attachment";

  it("logs the masked recipient and the error name only", async () => {
    read.mockRejectedValue(new TypeError("/var/data/secret/path"));

    await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(FAILURE_LINE, {
      toMasked: "an*@example.com",
      organizationId: "org-a",
      err: "TypeError",
    });
  });

  it("logs unknown for a thrown value that is not an Error", async () => {
    read.mockRejectedValue("/var/data/secret/path");

    await sendRaw({
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    });

    expect(error).toHaveBeenCalledWith(FAILURE_LINE, {
      toMasked: "an*@example.com",
      organizationId: "org-a",
      err: "unknown",
    });
  });

  it("adds the template id when the mail comes from a template", async () => {
    read.mockRejectedValue(new Error("x"));
    const template = mail.defineEmail({
      id: "test.invoice",
      props: z.object({}),
      subject: () => "Invoice",
      render: () => createElement("p", null, "Invoice"),
    });

    await mail.sendEmail({
      template,
      props: {},
      to: "ann@example.com",
      delivery: "direct",
      organizationId: "org-a",
      attachments: [REFERENCE],
    } as never);

    expect(error).toHaveBeenCalledWith(FAILURE_LINE, {
      toMasked: "an*@example.com",
      templateId: "test.invoice",
      organizationId: "org-a",
      err: "Error",
    });
  });

  it("leaves the organization id out when the mail has none", async () => {
    read.mockRejectedValue(new TypeError("x"));

    await sendRaw({
      delivery: "direct",
      attachments: [{ ...REFERENCE, organizationId: null }],
    });

    expect(error).toHaveBeenCalledWith(FAILURE_LINE, {
      toMasked: "an*@example.com",
      err: "TypeError",
    });
  });
});
