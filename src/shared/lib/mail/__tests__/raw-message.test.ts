// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildRawMailMessage } from "@/shared/lib/mail";
import { mailTransportMessage } from "@/shared/lib/mail/testing";

async function rawText(
  overrides: Parameters<typeof mailTransportMessage>[0] = {},
): Promise<string> {
  const raw = await buildRawMailMessage(
    mailTransportMessage(overrides).message,
  );
  return new TextDecoder().decode(raw);
}

describe("buildRawMailMessage", () => {
  it("returns bytes", async () => {
    const raw = await buildRawMailMessage(mailTransportMessage().message);

    expect(raw).toBeInstanceOf(Uint8Array);
    expect(raw.byteLength).toBeGreaterThan(0);
  });

  it("writes the headers of the message", async () => {
    const text = await rawText();

    expect(text).toContain("Auto-Submitted: auto-generated");
    expect(text).toContain("Subject: Test message");
    expect(text).toContain("To: jan@example.com");
    expect(text).toContain("From: Gato Project <noreply@example.com>");
  });

  it("writes every custom header it is given", async () => {
    const text = await rawText({
      message: {
        headers: {
          "Auto-Submitted": "auto-generated",
          "X-Acme-Trace": "trace-42",
        },
      },
    });

    expect(text).toContain("X-Acme-Trace: trace-42");
    expect(text).toContain("Auto-Submitted: auto-generated");
  });

  it("writes the reply-to address when given", async () => {
    const text = await rawText({ message: { replyTo: "help@acme.example" } });

    expect(text).toContain("Reply-To: help@acme.example");
  });

  it("writes the plain text and html bodies", async () => {
    const text = await rawText({
      message: { html: "<p>Hello Anna</p>", text: "Hello Anna" },
    });

    expect(text).toContain("Content-Type: text/plain");
    expect(text).toContain("Content-Type: text/html");
    expect(text).toContain("Hello Anna");
    expect(text).toContain("<p>Hello Anna</p>");
  });

  it("writes an attachment with its disposition and base64 content", async () => {
    const text = await rawText({
      message: {
        attachments: [
          {
            filename: "a.txt",
            contentType: "text/plain",
            content: new TextEncoder().encode("hello"),
          },
        ],
      },
    });

    expect(text).toContain("Content-Disposition: attachment; filename=a.txt");
    expect(text).toContain("aGVsbG8=");
  });

  it("writes no attachment part for a message without attachments", async () => {
    const text = await rawText();

    expect(text).not.toContain("Content-Disposition: attachment");
  });
});
