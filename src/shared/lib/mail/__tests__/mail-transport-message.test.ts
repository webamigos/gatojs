// @vitest-environment node
import { describe, expect, it } from "vitest";
import { mailTransportMessage } from "@/shared/lib/mail/testing";

describe("mailTransportMessage defaults", () => {
  it("returns the documented default message", () => {
    expect(mailTransportMessage().message).toEqual({
      from: { address: "noreply@example.com", name: "Gato Project" },
      to: "jan@example.com",
      subject: "Test message",
      html: "<p>Test message</p>",
      text: "Test message",
      headers: { "Auto-Submitted": "auto-generated" },
      attachments: [],
    });
  });

  it("returns the documented default context with a signal that is not aborted", () => {
    const { signal, ...rest } = mailTransportMessage().context;

    expect(rest).toEqual({
      templateId: "test.message",
      sensitive: false,
      delivery: "direct",
      idempotencyKey: "test-idempotency-key",
      attempt: 1,
    });
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal.aborted).toBe(false);
  });

  it("returns a fresh object on every call", () => {
    const first = mailTransportMessage();
    const second = mailTransportMessage();

    expect(first.message).not.toBe(second.message);
    expect(first.message.attachments).not.toBe(second.message.attachments);
    expect(first.message.headers).not.toBe(second.message.headers);
    expect(first.context.signal).not.toBe(second.context.signal);
  });
});

describe("mailTransportMessage overrides", () => {
  it("overrides context and message fields and keeps the rest", () => {
    const { message, context } = mailTransportMessage({
      context: { attempt: 3 },
      message: { to: "anna@example.com" },
    });

    expect(context.attempt).toBe(3);
    expect(context.idempotencyKey).toBe("test-idempotency-key");
    expect(context.delivery).toBe("direct");
    expect(message).toEqual({
      from: { address: "noreply@example.com", name: "Gato Project" },
      to: "anna@example.com",
      subject: "Test message",
      html: "<p>Test message</p>",
      text: "Test message",
      headers: { "Auto-Submitted": "auto-generated" },
      attachments: [],
    });
  });

  it("accepts only a message override and leaves the context at its defaults", () => {
    const { message, context } = mailTransportMessage({
      message: { subject: "Other" },
    });

    expect(message.subject).toBe("Other");
    expect(context.attempt).toBe(1);
    expect(context.templateId).toBe("test.message");
  });

  it("accepts only a context override and leaves the message at its defaults", () => {
    const { message, context } = mailTransportMessage({
      context: { sensitive: true, delivery: "queued", templateId: null },
    });

    expect(context.sensitive).toBe(true);
    expect(context.delivery).toBe("queued");
    expect(context.templateId).toBeNull();
    expect(message.to).toBe("jan@example.com");
  });

  it("takes a supplied abort signal as is", () => {
    const controller = new AbortController();
    controller.abort();

    const { context } = mailTransportMessage({
      context: { signal: controller.signal },
    });

    expect(context.signal).toBe(controller.signal);
    expect(context.signal.aborted).toBe(true);
  });

  it("does not leak an override into the next call", () => {
    mailTransportMessage({ message: { to: "anna@example.com" } });

    expect(mailTransportMessage().message.to).toBe("jan@example.com");
  });
});
