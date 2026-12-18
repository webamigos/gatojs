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
const organizations = vi.hoisted(() => [
  { id: "org-b", name: "Globex" },
  { id: "org-a", name: "Acme" },
  { id: "org-x", name: "<script>alert(1)</script>" },
]);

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
vi.mock("@/shared/config/project", () => ({
  project: { name: "Northwind Mail Test", slug: "northwind-mail-test" },
}));
vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => {
  const find = async (args: { where: { id: string } }) => {
    const row = organizations.find((item) => item.id === args.where.id);
    return row === undefined ? null : { name: row.name };
  };
  return { prisma: { organization: { findFirst: find, findUnique: find } } };
});

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");
type Layout = typeof import("@/shared/lib/mail/layout");
type Branding = typeof import("@/shared/lib/mail/organization-branding");

let mail: Mail;
let testing: Testing;
let layout: Layout;
let branding: Branding;
let capture: ReturnType<Testing["captureMail"]> | null;
let handler: ReturnType<typeof vi.fn>;
let runtime: {
  entries: readonly { envelope: { payload: unknown } }[];
} | null;

function templates() {
  const branded = mail.defineEmail({
    id: "test.branded",
    props: z.object({}),
    subject: () => "Branded",
    render: ({ locale }) => (
      <layout.EmailLayout preview="Branded" locale={locale}>
        <p>Body text</p>
      </layout.EmailLayout>
    ),
  });
  const invoice = mail.defineEmail({
    id: "test.invoice",
    props: z.object({}),
    subject: ({ organizationName }) =>
      "Invoice from " + (organizationName ?? "us"),
    render: ({ organizationName }) => <p>Org: {organizationName ?? "none"}</p>,
  });
  return { branded, invoice };
}

let fixtures: ReturnType<typeof templates>;

function startCapture() {
  capture = testing.captureMail();
  return capture;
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
    replyTo: z.string().optional(),
    senderName: z.string().optional(),
  });
  const modules = [
    {
      module: "jobs",
      value: {
        "jobs.send-mail": { scope: "organization", payload, run: handler },
        "jobs.send-system-mail": { scope: "system", payload, run: handler },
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
  runtime = memory as never;
}

describe("organization context in mail", () => {
  beforeEach(async () => {
    envMock.MAIL_PROVIDER = undefined;
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
    envMock.EMAIL_FROM = "Gato Project <noreply@example.com>";
    registry.config = {};
    registry.moduleJobs.splice(0, registry.moduleJobs.length);
    registry.jobRuntimes.splice(0, registry.jobRuntimes.length);
    sendMail.mockReset();
    info.mockReset();
    error.mockReset();
    warn.mockReset();
    capture = null;
    runtime = null;
    handler = vi.fn();
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    testing = await import("@/shared/lib/mail/testing");
    layout = await import("@/shared/lib/mail/layout");
    branding = await import("@/shared/lib/mail/organization-branding");
    fixtures = templates();
  });

  afterEach(() => {
    capture?.restore();
  });

  it("renders the organization name and the project name for the given organization only", async () => {
    const outbox = startCapture();

    const result = await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
      organizationId: "org-a",
    });

    expect(result.ok).toBe(true);
    expect(outbox.sent[0]?.html).toContain("Acme");
    expect(outbox.sent[0]?.html).toContain("Northwind Mail Test");
    expect(outbox.sent[0]?.html).not.toContain("Globex");
    expect(outbox.sent[0]?.organizationId).toBe("org-a");
  });

  it("renders the other organization's name when that organization is given", async () => {
    const outbox = startCapture();

    await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
      organizationId: "org-b",
    });

    expect(outbox.sent[0]?.html).toContain("Globex");
    expect(outbox.sent[0]?.html).not.toContain("Acme");
  });

  it("puts the organization line under the project name", async () => {
    const outbox = startCapture();

    await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
      organizationId: "org-a",
    });

    const html = outbox.sent[0]?.html ?? "";
    expect(html.indexOf("Northwind Mail Test")).toBeGreaterThanOrEqual(0);
    expect(html.indexOf("Northwind Mail Test")).toBeLessThan(
      html.indexOf("Acme"),
    );
  });

  it("sends an unknown organization without an organization line and warns once", async () => {
    const outbox = startCapture();

    const result = await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
      organizationId: "org-missing",
    });

    expect(result).toEqual({ ok: true, queued: false, id: null });
    expect(outbox.sent[0]?.html).not.toContain("Acme");
    expect(outbox.sent[0]?.html).not.toContain("Globex");
    expect(outbox.sent[0]?.html).toContain("Northwind Mail Test");
    expect(outbox.sent[0]?.organizationId).toBe("org-missing");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("renders no organization line and records null without an organizationId", async () => {
    const outbox = startCapture();

    await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
    });

    expect(outbox.sent[0]?.html).not.toContain("Acme");
    expect(outbox.sent[0]?.html).not.toContain("Globex");
    expect(outbox.sent[0]?.organizationId).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it("escapes markup in the organization name", async () => {
    const outbox = startCapture();

    await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
      organizationId: "org-x",
    });

    expect(outbox.sent[0]?.html).not.toContain("<script>alert(1)</script>");
    expect(outbox.sent[0]?.html).toContain("&lt;script&gt;");
  });

  it("gives the subject and render contexts the organization name", async () => {
    const outbox = startCapture();

    await mail.sendEmail({
      template: fixtures.invoice,
      to: "ann@example.com",
      props: {},
      organizationId: "org-a",
    });

    expect(outbox.sent[0]?.subject).toBe("Invoice from Acme");
    expect(outbox.sent[0]?.html).toContain("Org: Acme");
  });

  it("gives the subject and render contexts null without an organizationId", async () => {
    const outbox = startCapture();

    await mail.sendEmail({
      template: fixtures.invoice,
      to: "ann@example.com",
      props: {},
    });

    expect(outbox.sent[0]?.subject).toBe("Invoice from us");
    expect(outbox.sent[0]?.html).toContain("Org: none");
  });

  it("renders the organization name into the queued payload before enqueue", async () => {
    await installMemoryRuntime();

    const result = await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
      organizationId: "org-a",
      delivery: "queued",
    });

    expect(result).toEqual({ ok: true, queued: true, id: null });
    const payload = runtime?.entries[0]?.envelope.payload as { html: string };
    expect(payload.html).toContain("Acme");
    expect(payload.html).not.toContain("Globex");
  });

  it("puts replyTo and senderName into the queued payload", async () => {
    await installMemoryRuntime();

    await mail.sendEmail({
      template: fixtures.branded,
      to: "ann@example.com",
      props: {},
      locale: "en",
      organizationId: "org-a",
      delivery: "queued",
      replyTo: "help@acme.example",
      senderName: "Acme",
    });

    expect(runtime?.entries[0]?.envelope.payload).toMatchObject({
      replyTo: "help@acme.example",
      senderName: "Acme",
    });
  });

  describe("loadOrganizationName", () => {
    it("returns the name of the requested organization", async () => {
      expect(await branding.loadOrganizationName("org-a")).toBe("Acme");
      expect(await branding.loadOrganizationName("org-b")).toBe("Globex");
    });

    it("returns null for an organization that does not exist", async () => {
      expect(await branding.loadOrganizationName("nope")).toBeNull();
    });
  });
});
