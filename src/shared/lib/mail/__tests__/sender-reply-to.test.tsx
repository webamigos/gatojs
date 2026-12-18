// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));
const info = vi.hoisted(() => vi.fn());
const error = vi.hoisted(() => vi.fn());
const warn = vi.hoisted(() => vi.fn());
const debug = vi.hoisted(() => vi.fn());
const transportSend = vi.hoisted(() => vi.fn());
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

vi.mock("nodemailer", () => ({ default: { createTransport } }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info, error, warn, debug },
}));
vi.mock("@/env", () => ({ env: envMock, gatoConfig: {} }));
vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  gatoConfig: {},
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: { organization: { findFirst: async () => null } },
}));

type Mail = typeof import("@/shared/lib/mail");
type Testing = typeof import("@/shared/lib/mail/testing");

let mail: Mail;
let testing: Testing;
let capture: ReturnType<Testing["captureMail"]> | null;
let transport: ReturnType<Testing["useMailTransport"]> | null;

function useRecordingTransport() {
  transport = testing.useMailTransport({ id: "rec", send: transportSend });
}

function greeting() {
  return mail.defineEmail({
    id: "test.greeting",
    props: z.object({ name: z.string() }),
    subject: ({ props }) => `Hello ${props.name}`,
    render: ({ props }) => <p>Hello {props.name}</p>,
  });
}

function sendWith(extra: Record<string, unknown>) {
  return mail.sendEmail({
    template: greeting(),
    to: "ann@example.com",
    props: { name: "Ann" },
    locale: "en",
    delivery: "direct",
    ...extra,
  } as never);
}

function noProviderCall() {
  expect(sendMail).not.toHaveBeenCalled();
  expect(transportSend).not.toHaveBeenCalled();
}

describe("replyTo and senderName", () => {
  beforeEach(async () => {
    envMock.MAIL_PROVIDER = undefined;
    envMock.SMTP_URL = "smtp://127.0.0.1:1025";
    envMock.SMTP_HOST = undefined;
    envMock.EMAIL_FROM = "Gato Project <noreply@example.com>";
    sendMail.mockReset();
    sendMail.mockResolvedValue({ messageId: "<smtp-1@example.com>" });
    info.mockReset();
    error.mockReset();
    warn.mockReset();
    transportSend.mockReset();
    transportSend.mockResolvedValue({ id: "rec-1" });
    capture = null;
    transport = null;
    vi.resetModules();
    mail = await import("@/shared/lib/mail");
    testing = await import("@/shared/lib/mail/testing");
  });

  afterEach(() => {
    capture?.restore();
    transport?.restore();
  });

  describe("replyTo", () => {
    it("hands replyTo to the SMTP transport", async () => {
      const result = await sendWith({ replyTo: "help@acme.example" });

      expect(result.ok).toBe(true);
      expect(sendMail.mock.calls[0]?.[0].replyTo).toBe("help@acme.example");
    });

    it("hands replyTo to a module transport", async () => {
      useRecordingTransport();

      const result = await sendWith({ replyTo: "help@acme.example" });

      expect(result.ok).toBe(true);
      expect(transportSend.mock.calls[0]?.[0].replyTo).toBe(
        "help@acme.example",
      );
    });

    it("records replyTo in the captured entry and null without it", async () => {
      capture = testing.captureMail();

      await sendWith({ replyTo: "help@acme.example" });
      await sendWith({});

      expect(capture.sent[0]?.replyTo).toBe("help@acme.example");
      expect(capture.sent[1]?.replyTo).toBeNull();
    });

    it("sends raw mail with replyTo", async () => {
      await mail.sendEmail({
        subject: "Raw",
        trustedHtml: "<p>Raw</p>",
        to: "ann@example.com",
        delivery: "direct",
        replyTo: "help@acme.example",
      });

      expect(sendMail.mock.calls[0]?.[0].replyTo).toBe("help@acme.example");
    });

    it.each([
      ["a header break", "x@example.com\r\nBcc: e@example.com"],
      ["a lone line feed", "x@example.com\nBcc: e@example.com"],
      ["not an address", "not-an-address"],
      ["a display name", "A <a@example.com>"],
      ["two addresses", "a@example.com,b@example.com"],
      ["an empty string", ""],
    ])(
      "refuses replyTo that is %s without calling a provider",
      async (_l, v) => {
        const result = await sendWith({ replyTo: v });

        expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
        noProviderCall();
      },
    );

    it("refuses an invalid replyTo through a module transport as well", async () => {
      useRecordingTransport();

      const result = await sendWith({ replyTo: "not-an-address" });

      expect(result).toEqual({ ok: false, code: "mail.invalid-recipient" });
      noProviderCall();
    });
  });

  describe("senderName", () => {
    it("replaces the display name and keeps the EMAIL_FROM address over SMTP", async () => {
      await sendWith({ senderName: "Acme Sp. z o.o." });

      expect(sendMail.mock.calls[0]?.[0].from).toEqual({
        name: "Acme Sp. z o.o.",
        address: "noreply@example.com",
      });
    });

    it("replaces the display name and keeps the EMAIL_FROM address over a module transport", async () => {
      useRecordingTransport();

      await sendWith({ senderName: "Acme Sp. z o.o." });

      expect(transportSend.mock.calls[0]?.[0].from).toEqual({
        name: "Acme Sp. z o.o.",
        address: "noreply@example.com",
      });
    });

    it("keeps the configured sender when no senderName is given", async () => {
      await sendWith({});

      expect(sendMail.mock.calls[0]?.[0].from).toEqual({
        name: "Gato Project",
        address: "noreply@example.com",
      });
    });

    it("sends a bare address without a name when EMAIL_FROM has no display name", async () => {
      envMock.EMAIL_FROM = "noreply@example.com";

      await sendWith({});

      expect(sendMail.mock.calls[0]?.[0].from).toEqual({
        address: "noreply@example.com",
      });
    });

    it("adds the name to a bare EMAIL_FROM address", async () => {
      envMock.EMAIL_FROM = "noreply@example.com";

      await sendWith({ senderName: "Acme" });

      expect(sendMail.mock.calls[0]?.[0].from).toEqual({
        name: "Acme",
        address: "noreply@example.com",
      });
    });

    it("accepts a name of 100 characters", async () => {
      const name = "a".repeat(100);

      const result = await sendWith({ senderName: name });

      expect(result.ok).toBe(true);
      expect(sendMail.mock.calls[0]?.[0].from).toEqual({
        name,
        address: "noreply@example.com",
      });
    });

    it("refuses a name of 101 characters", async () => {
      const result = await sendWith({ senderName: "a".repeat(101) });

      expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
      noProviderCall();
    });

    it.each([
      ["a header break", "Acme\r\nBcc: evil@example.com"],
      ["a lone line feed", "Acme\nBcc: evil@example.com"],
      ["a lone carriage return", "Acme\rBcc: evil@example.com"],
      ["an address in angle brackets", "Evil <evil@example.com>"],
      ["a closing angle bracket", "Acme>"],
      ["a double quote", 'a"b'],
      ["an empty string", ""],
    ])(
      "refuses a name that is %s without calling a provider",
      async (_l, v) => {
        const result = await sendWith({ senderName: v });

        expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
        noProviderCall();
      },
    );

    it.each([
      ["a tab", "Acme\tInc"],
      ["a C0 control character", "Acme\x01Inc"],
      ["an escape character", "Acme\x1bInc"],
      ["a DEL character", "Acme\x7fInc"],
      ["a NUL character", "Acme\0Inc"],
      ["a next line character", "Acme\u0085Inc"],
      ["a line separator", "Acme\u2028Inc"],
      ["a paragraph separator", "Acme\u2029Inc"],
    ])(
      "refuses a name that contains %s without calling a provider",
      async (_l, v) => {
        const result = await sendWith({ senderName: v });

        expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
        noProviderCall();
      },
    );

    it("accepts a name with accented letters", async () => {
      const result = await sendWith({ senderName: "Zażółć Sp. z o.o." });

      expect(result.ok).toBe(true);
      expect(sendMail.mock.calls[0]?.[0].from).toEqual({
        name: "Zażółć Sp. z o.o.",
        address: "noreply@example.com",
      });
    });

    test.prop([
      fc.stringMatching(/^[A-Za-z0-9]([A-Za-z0-9 .]{0,98}[A-Za-z0-9])?$/),
    ])("accepts a plain name and never changes the address", async (name) => {
      sendMail.mockClear();

      const result = await sendWith({ senderName: name });

      expect(result.ok).toBe(true);
      expect(sendMail.mock.calls[0]?.[0].from).toEqual({
        name,
        address: "noreply@example.com",
      });
    });

    test.prop([
      fc.stringMatching(/^[A-Za-z0-9 ]{0,10}$/),
      fc.constantFrom("\r", "\n", "<", ">", '"'),
      fc.stringMatching(/^[A-Za-z0-9 ]{0,10}$/),
    ])("refuses any name containing a forbidden character", async (a, c, b) => {
      sendMail.mockClear();

      const result = await sendWith({ senderName: `${a}${c}${b}` });

      expect(result).toEqual({ ok: false, code: "mail.invalid-header" });
      expect(sendMail).not.toHaveBeenCalled();
    });
  });
});
