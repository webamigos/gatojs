// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mailTransportMessage } from "@/shared/lib/mail/testing";
import { MailTransportError } from "@/shared/lib/mail";
import {
  classifyResendError,
  createResendTransport,
} from "../services/resend-transport";

type ResendAnswer = {
  data: { id: string | null } | null;
  error: { statusCode: number | null; name: string; message: string } | null;
};

const send =
  vi.fn<(payload: object, options?: object) => Promise<ResendAnswer>>();

function transport() {
  return createResendTransport({
    client: async () => ({ emails: { send } }),
  } as never);
}

function acme(overrides: Parameters<typeof mailTransportMessage>[0] = {}) {
  return mailTransportMessage({
    ...overrides,
    message: {
      from: { address: "noreply@example.com", name: "Acme" },
      ...overrides.message,
    },
    context: { idempotencyKey: "job-7", ...overrides.context },
  });
}

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ data: { id: "re-1" }, error: null });
});

describe("createResendTransport", () => {
  it("has the transport id resend", () => {
    expect(transport().id).toBe("resend");
  });

  it("sends one payload with the recipient as an array and the idempotency key as an option, and returns the Resend id", async () => {
    const { message, context } = acme();

    const result = await transport().send(message, context);

    expect(result).toEqual({ id: "re-1" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]).toStrictEqual([
      {
        from: "Acme <noreply@example.com>",
        to: ["jan@example.com"],
        subject: "Test message",
        html: "<p>Test message</p>",
        text: "Test message",
        headers: { "Auto-Submitted": "auto-generated" },
      },
      { idempotencyKey: "job-7" },
    ]);
  });

  it("passes the idempotency key of each call, not a fixed one", async () => {
    const { message, context } = acme({
      context: { idempotencyKey: "job-99" },
    });

    await transport().send(message, context);

    expect(send.mock.calls[0]?.[1]).toStrictEqual({
      idempotencyKey: "job-99",
    });
  });

  it("sends only the bare address as from when the sender has no name", async () => {
    const { message, context } = acme({
      message: { from: { address: "noreply@example.com" } },
    });

    await transport().send(message, context);

    expect(send.mock.calls[0]?.[0]).toMatchObject({
      from: "noreply@example.com",
    });
  });

  it("quotes a sender name that contains a comma", async () => {
    const { message, context } = acme({
      message: { from: { address: "noreply@example.com", name: "Acme, Inc." } },
    });

    await transport().send(message, context);

    expect(send.mock.calls[0]?.[0]).toMatchObject({
      from: '"Acme, Inc." <noreply@example.com>',
    });
  });

  it("escapes a backslash in a quoted sender name", async () => {
    const { message, context } = acme({
      message: {
        from: { address: "noreply@example.com", name: "Acme\\Ops, Inc." },
      },
    });

    await transport().send(message, context);

    expect(send.mock.calls[0]?.[0]).toMatchObject({
      from: '"Acme\\\\Ops, Inc." <noreply@example.com>',
    });
  });

  it("sends replyTo when the message has one and omits the key otherwise", async () => {
    const withReplyTo = acme({ message: { replyTo: "help@example.com" } });
    const without = acme();

    await transport().send(withReplyTo.message, withReplyTo.context);
    await transport().send(without.message, without.context);

    expect(send.mock.calls[0]?.[0]).toMatchObject({
      replyTo: "help@example.com",
    });
    expect(Object.keys(send.mock.calls[1]?.[0] ?? {})).not.toContain("replyTo");
  });

  it("sends an attachment with its filename, content type and the bytes as a Buffer", async () => {
    const { message, context } = acme({
      message: {
        attachments: [
          {
            filename: "a.txt",
            contentType: "text/plain",
            content: new Uint8Array([104, 101, 108, 108, 111]),
          },
        ],
      },
    });

    await transport().send(message, context);

    expect(send.mock.calls[0]?.[0]).toStrictEqual({
      from: "Acme <noreply@example.com>",
      to: ["jan@example.com"],
      subject: "Test message",
      html: "<p>Test message</p>",
      text: "Test message",
      headers: { "Auto-Submitted": "auto-generated" },
      attachments: [
        {
          filename: "a.txt",
          content: Buffer.from("hello"),
          contentType: "text/plain",
        },
      ],
    });
  });

  it("keeps the order of several attachments and does not read bytes outside a sliced view", async () => {
    const backing = new Uint8Array([9, 9, 104, 105, 9, 9]);
    const { message, context } = acme({
      message: {
        attachments: [
          {
            filename: "first.txt",
            contentType: "text/plain",
            content: backing.subarray(2, 4),
          },
          {
            filename: "second.bin",
            contentType: "application/octet-stream",
            content: new Uint8Array([1, 2]),
          },
        ],
      },
    });

    await transport().send(message, context);

    const payload = send.mock.calls[0]?.[0] as {
      attachments: { filename: string; content: Buffer }[];
    };
    expect(payload.attachments.map((entry) => entry.filename)).toEqual([
      "first.txt",
      "second.bin",
    ]);
    expect(payload.attachments[0]?.content).toStrictEqual(Buffer.from("hi"));
    expect(payload.attachments[1]?.content).toStrictEqual(Buffer.from([1, 2]));
  });

  it("resolves a null id when Resend answers with neither data nor error", async () => {
    send.mockResolvedValue({ data: null, error: null });
    const { message, context } = acme();

    await expect(transport().send(message, context)).resolves.toEqual({
      id: null,
    });
  });

  it("resolves a null id when the answer data carries a null id", async () => {
    send.mockResolvedValue({ data: { id: null }, error: null });
    const { message, context } = acme();

    await expect(transport().send(message, context)).resolves.toEqual({
      id: null,
    });
  });

  it("rejects with a permanent MailTransportError carrying the status and the provider message when Resend answers with a 403 error", async () => {
    send.mockResolvedValue({
      data: null,
      error: {
        statusCode: 403,
        name: "invalid_from_address",
        message: "jan@example.com is not allowed",
      },
    });
    const { message, context } = acme();

    const failure = await transport()
      .send(message, context)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MailTransportError);
    expect(failure).toMatchObject({
      permanent: true,
      status: "403 invalid_from_address",
      message: "jan@example.com is not allowed",
    });
  });

  it("rejects with a transient MailTransportError when Resend answers with a 429 error", async () => {
    send.mockResolvedValue({
      data: null,
      error: {
        statusCode: 429,
        name: "rate_limit_exceeded",
        message: "Too many requests",
      },
    });
    const { message, context } = acme();

    const failure = await transport()
      .send(message, context)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MailTransportError);
    expect(failure).toMatchObject({
      permanent: false,
      status: "429 rate_limit_exceeded",
    });
  });

  it("rejects with a transient MailTransportError when the client call itself throws a network error", async () => {
    send.mockRejectedValue(new TypeError("fetch failed"));
    const { message, context } = acme();

    const failure = await transport()
      .send(message, context)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MailTransportError);
    expect(failure).toMatchObject({
      permanent: false,
      message: "fetch failed",
    });
  });

  it("rejects with a transient MailTransportError when the client cannot be created", async () => {
    const broken = createResendTransport({
      client: async () => {
        throw new Error("cannot load resend");
      },
    } as never);
    const { message, context } = acme();

    const failure = await broken
      .send(message, context)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(MailTransportError);
    expect(failure).toMatchObject({ permanent: false });
  });

  it("does not send anything twice for one send call", async () => {
    const { message, context } = acme();

    await transport().send(message, context);

    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe("classifyResendError", () => {
  it("treats a 409 invalid_idempotent_request as permanent", () => {
    expect(
      classifyResendError({
        statusCode: 409,
        name: "invalid_idempotent_request",
        message: "reused key",
      }).permanent,
    ).toBe(true);
  });

  it.each([
    [400, "invalid_idempotent_request"],
    [401, "missing_api_key"],
    [403, "invalid_from_address"],
    [404, "not_found"],
    [422, "validation_error"],
    [499, "client_closed"],
  ])("treats status %i as permanent", (statusCode, name) => {
    const classified = classifyResendError({
      statusCode,
      name,
      message: "refused",
    });

    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(true);
    expect(classified.status).toBe(`${statusCode} ${name}`);
    expect(classified.message).toBe("refused");
  });

  it.each([
    [408, "request_timeout"],
    [429, "rate_limit_exceeded"],
    [500, "application_error"],
    [503, "service_unavailable"],
    [599, "gateway_error"],
    [409, "concurrent_idempotent_requests"],
  ])("treats status %i as transient", (statusCode, name) => {
    const classified = classifyResendError({
      statusCode,
      name,
      message: "try later",
    });

    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(false);
    expect(classified.status).toBe(`${statusCode} ${name}`);
  });

  it.each([[302], [200], [399]])(
    "treats status %i below 400 as transient and reports it",
    (statusCode) => {
      const classified = classifyResendError({
        statusCode,
        name: "redirected",
        message: "moved",
      });

      expect(classified.permanent).toBe(false);
      expect(classified.status).toBe(`${statusCode} redirected`);
    },
  );

  it("reports a status without a name as the bare code", () => {
    const classified = classifyResendError({
      statusCode: 422,
      message: "bad",
    });

    expect(classified.permanent).toBe(true);
    expect(classified.status).toBe("422");
  });

  it("falls back to String(error) when the message is not a string", () => {
    const classified = classifyResendError({
      statusCode: 500,
      name: "application_error",
      message: 42,
    });

    expect(classified.permanent).toBe(false);
    expect(classified.status).toBeUndefined();
    expect(classified.message).toBe("[object Object]");
  });

  it("returns an existing MailTransportError unchanged", () => {
    const original = new MailTransportError("already", {
      permanent: true,
      status: "x",
    });

    expect(classifyResendError(original)).toBe(original);
  });

  it("treats a null status code as transient", () => {
    const classified = classifyResendError({
      statusCode: null,
      name: "application_error",
      message: "Unable to fetch data",
    });

    expect(classified.status).toBeUndefined();
    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(false);
    expect(classified.message).toBe("Unable to fetch data");
  });

  it("treats a network TypeError as transient and keeps its message", () => {
    const classified = classifyResendError(new TypeError("fetch failed"));

    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(false);
    expect(classified.message).toBe("fetch failed");
  });

  it.each([["boom"], [undefined], [null], [42]])(
    "treats the non-error value %j as transient",
    (value) => {
      const classified = classifyResendError(value);

      expect(classified).toBeInstanceOf(MailTransportError);
      expect(classified.permanent).toBe(false);
    },
  );

  test.prop([
    fc
      .integer({ min: 400, max: 499 })
      .filter((statusCode) => statusCode !== 408 && statusCode !== 429),
    fc
      .stringMatching(/^[a-z_]{1,40}$/)
      .filter((name) => name !== "concurrent_idempotent_requests"),
  ])(
    "treats every 4xx status except 408 and 429 as permanent unless it is a concurrent idempotent request",
    (statusCode, name) => {
      expect(
        classifyResendError({ statusCode, name, message: "m" }).permanent,
      ).toBe(true);
    },
  );

  test.prop([
    fc.integer({ min: 500, max: 599 }),
    fc.stringMatching(/^[a-z_]{1,20}$/),
  ])("treats every 5xx status as transient", (statusCode, name) => {
    expect(
      classifyResendError({ statusCode, name, message: "m" }).permanent,
    ).toBe(false);
  });
});
