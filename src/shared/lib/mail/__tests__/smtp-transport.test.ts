// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.hoisted(() => vi.fn());
const createTransport = vi.hoisted(() => vi.fn(() => ({ sendMail })));

vi.mock("nodemailer", () => ({ default: { createTransport } }));

type SmtpModule = typeof import("@/shared/lib/mail/smtp-transport");
type TransportModule = typeof import("@/shared/lib/mail/transport");

let smtp: SmtpModule;
let MailTransportError: TransportModule["MailTransportError"];

const MESSAGE = {
  from: { address: "noreply@example.com", name: "Acme" },
  to: "anna@example.com",
  subject: "Hi",
  html: "<p>Hi</p>",
  text: "Hi",
  headers: { "Auto-Submitted": "auto-generated" },
  attachments: [] as {
    filename: string;
    contentType: string;
    content: Uint8Array;
  }[],
};

const CONTEXT = {
  templateId: null,
  sensitive: false,
  delivery: "direct" as const,
  idempotencyKey: "key-1",
  attempt: 1,
  signal: new AbortController().signal,
};

beforeEach(async () => {
  sendMail.mockReset();
  createTransport.mockClear();
  vi.resetModules();
  smtp = await import("@/shared/lib/mail/smtp-transport");
  ({ MailTransportError } = await import("@/shared/lib/mail/transport"));
});

describe("classifySmtpError", () => {
  it.each([
    [
      "a 450 recipient refusal carrying EENVELOPE",
      { responseCode: 450, code: "EENVELOPE" },
    ],
    ["a 454 auth failure carrying EAUTH", { responseCode: 454, code: "EAUTH" }],
    ["response code 400", { responseCode: 400 }],
    ["response code 499", { responseCode: 499 }],
    ["a connection error", { code: "ECONNECTION" }],
    [
      "response code 600 with a connection error",
      { responseCode: 600, code: "ECONNECTION" },
    ],
    ["a plain Error", new Error("boom")],
    ["a string", "text"],
  ])("treats %s as transient", (_label, failure) => {
    const classified = smtp.classifySmtpError(failure);

    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(false);
  });

  it.each([
    ["response code 500", { responseCode: 500 }],
    [
      "a 550 refusal carrying EENVELOPE",
      { responseCode: 550, code: "EENVELOPE" },
    ],
    ["response code 599", { responseCode: 599 }],
    ["EAUTH without a response code", { code: "EAUTH" }],
    ["EENVELOPE without a response code", { code: "EENVELOPE" }],
  ])("treats %s as permanent", (_label, failure) => {
    const classified = smtp.classifySmtpError(failure);

    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(true);
  });

  it("joins the code and the response code into the status", () => {
    expect(
      smtp.classifySmtpError({ code: "EENVELOPE", responseCode: 550 }).status,
    ).toBe("EENVELOPE 550");
  });

  it("uses the code alone as the status when there is no response code", () => {
    expect(smtp.classifySmtpError({ code: "EAUTH" }).status).toBe("EAUTH");
  });

  it("uses the response code alone as the status when there is no code", () => {
    expect(smtp.classifySmtpError({ responseCode: 421 }).status).toBe("421");
  });

  it("leaves the status undefined for an error without codes", () => {
    expect(smtp.classifySmtpError(new Error("boom")).status).toBeUndefined();
  });

  it("keeps the message of the original error", () => {
    const failure = Object.assign(new Error("rejected"), {
      code: "EENVELOPE",
      responseCode: 550,
    });

    expect(smtp.classifySmtpError(failure).message).toBe("rejected");
  });

  test.prop([
    fc.integer({ min: 400, max: 499 }),
    fc.constantFrom(undefined, "EENVELOPE", "EAUTH", "ECONNECTION"),
  ])(
    "treats every 4xx response code as transient, whatever the code",
    (responseCode, code) => {
      expect(smtp.classifySmtpError({ responseCode, code }).permanent).toBe(
        false,
      );
    },
  );

  test.prop([
    fc.integer({ min: 500, max: 599 }),
    fc.constantFrom(undefined, "EENVELOPE", "EAUTH", "ECONNECTION"),
  ])(
    "treats every 5xx response code as permanent, whatever the code",
    (responseCode, code) => {
      expect(smtp.classifySmtpError({ responseCode, code }).permanent).toBe(
        true,
      );
    },
  );
});

describe("smtpTransport", () => {
  it("has the id smtp", () => {
    expect(smtp.smtpTransport("smtp://localhost:1025").id).toBe("smtp");
  });

  it("opens nodemailer with the settings it was given", async () => {
    sendMail.mockResolvedValue({ messageId: "<m1@x>" });

    await smtp.smtpTransport("smtp://localhost:1025").send(MESSAGE, CONTEXT);

    expect(createTransport).toHaveBeenCalledWith("smtp://localhost:1025");
  });

  it("returns the nodemailer message id", async () => {
    sendMail.mockResolvedValue({ messageId: "<m1@x>" });

    await expect(
      smtp.smtpTransport("smtp://localhost:1025").send(MESSAGE, CONTEXT),
    ).resolves.toEqual({ id: "<m1@x>" });
  });

  it("returns a null id when nodemailer reports no message id", async () => {
    sendMail.mockResolvedValue({});

    await expect(
      smtp.smtpTransport("smtp://localhost:1025").send(MESSAGE, CONTEXT),
    ).resolves.toEqual({ id: null });
  });

  it("maps the sender, recipient, subject, bodies and headers onto nodemailer", async () => {
    sendMail.mockResolvedValue({ messageId: "<m1@x>" });

    await smtp.smtpTransport("smtp://localhost:1025").send(MESSAGE, CONTEXT);

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0]).toMatchObject({
      from: { name: "Acme", address: "noreply@example.com" },
      to: "anna@example.com",
      subject: "Hi",
      html: "<p>Hi</p>",
      text: "Hi",
      headers: { "Auto-Submitted": "auto-generated" },
    });
    expect(sendMail.mock.calls[0]?.[0].headers).toEqual({
      "Auto-Submitted": "auto-generated",
    });
  });

  it("maps a sender without a name to its bare address", async () => {
    sendMail.mockResolvedValue({ messageId: "<m1@x>" });

    await smtp
      .smtpTransport("smtp://localhost:1025")
      .send({ ...MESSAGE, from: { address: "noreply@example.com" } }, CONTEXT);

    expect(sendMail.mock.calls[0]?.[0].from).toEqual({
      address: "noreply@example.com",
    });
  });

  it("hands replyTo through", async () => {
    sendMail.mockResolvedValue({ messageId: "<m1@x>" });

    await smtp
      .smtpTransport("smtp://localhost:1025")
      .send({ ...MESSAGE, replyTo: "help@acme.example" }, CONTEXT);

    expect(sendMail.mock.calls[0]?.[0].replyTo).toBe("help@acme.example");
  });

  it("hands attachments over as Buffers with filename and content type", async () => {
    sendMail.mockResolvedValue({ messageId: "<m1@x>" });

    await smtp.smtpTransport("smtp://localhost:1025").send(
      {
        ...MESSAGE,
        attachments: [
          {
            filename: "a.txt",
            contentType: "text/plain",
            content: new TextEncoder().encode("hello"),
          },
        ],
      },
      CONTEXT,
    );

    const attachments = sendMail.mock.calls[0]?.[0].attachments;
    expect(attachments).toHaveLength(1);
    expect(attachments[0].filename).toBe("a.txt");
    expect(attachments[0].contentType).toBe("text/plain");
    expect(Buffer.isBuffer(attachments[0].content)).toBe(true);
    expect(attachments[0].content.toString("utf8")).toBe("hello");
  });

  it("throws a permanent MailTransportError for a 550 refusal", async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error("rejected"), {
        code: "EENVELOPE",
        responseCode: 550,
      }),
    );

    const failure = await smtp
      .smtpTransport("smtp://localhost:1025")
      .send(MESSAGE, CONTEXT)
      .then(
        () => undefined,
        (thrown: unknown) => thrown,
      );

    expect(failure).toBeInstanceOf(MailTransportError);
    expect(failure).toMatchObject({
      message: "rejected",
      permanent: true,
      status: "EENVELOPE 550",
    });
  });

  it("throws a transient MailTransportError for a refused connection", async () => {
    sendMail.mockRejectedValue(
      Object.assign(new Error("refused"), { code: "ECONNECTION" }),
    );

    const failure = await smtp
      .smtpTransport("smtp://localhost:1025")
      .send(MESSAGE, CONTEXT)
      .then(
        () => undefined,
        (thrown: unknown) => thrown,
      );

    expect(failure).toBeInstanceOf(MailTransportError);
    expect(failure).toMatchObject({
      message: "refused",
      permanent: false,
      status: "ECONNECTION",
    });
  });
});
