// @vitest-environment node
import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mailTransportMessage } from "@/shared/lib/mail/testing";
import { MailTransportError } from "@/shared/lib/mail";
import {
  SES_MAX_RAW_MESSAGE_BYTES,
  classifySesError,
  createSesTransport,
  sesTagValue,
} from "../services/ses-transport";

type SentCommand = { input: Record<string, unknown> };
type SendOptions = { abortSignal: AbortSignal };

const clientSend =
  vi.fn<
    (
      command: SentCommand,
      options: SendOptions,
    ) => Promise<{ MessageId?: string }>
  >();
const fakeClient = { send: clientSend };

function abortError(): Error {
  return Object.assign(new Error("Request aborted"), { name: "AbortError" });
}

function sesError(name: string, message = "x"): Error {
  return Object.assign(new Error(message), { name });
}

function transport(
  options: { configurationSet?: string; maxRawBytes?: number } = {},
) {
  return createSesTransport({
    client: async () => fakeClient,
    settings: () => ({ configurationSet: options.configurationSet }),
    ...(options.maxRawBytes === undefined
      ? {}
      : { maxRawBytes: options.maxRawBytes }),
  });
}

function fixture(
  overrides: Parameters<typeof mailTransportMessage>[0] = {},
  signal: AbortSignal = new AbortController().signal,
) {
  return mailTransportMessage({
    message: {
      from: { address: "noreply@example.com", name: "Acme" },
      ...overrides.message,
    },
    context: { templateId: "users.welcome", signal, ...overrides.context },
  });
}

function sentInput(call = 0): Record<string, unknown> {
  const command = clientSend.mock.calls[call]?.[0];
  if (command === undefined) {
    throw new Error(`client.send call ${call} not made`);
  }
  return command.input;
}

function rawText(call = 0): string {
  const content = sentInput(call).Content as { Raw: { Data: Uint8Array } };
  return new TextDecoder().decode(content.Raw.Data);
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (thrown: unknown) => thrown,
  );
}

beforeEach(() => {
  clientSend.mockReset();
  clientSend.mockResolvedValue({ MessageId: "0100-abc" });
});

describe("createSesTransport send", () => {
  it("returns the SES MessageId as the transport id", async () => {
    const { message, context } = fixture();

    await expect(
      transport({ configurationSet: "app" }).send(message, context),
    ).resolves.toEqual({ id: "0100-abc" });
  });

  it("calls client.send once with the raw SendEmail input, configuration set and template tag", async () => {
    const { message, context } = fixture();

    await transport({ configurationSet: "app" }).send(message, context);

    expect(clientSend).toHaveBeenCalledTimes(1);
    expect(sentInput()).toEqual({
      FromEmailAddress: "noreply@example.com",
      Destination: { ToAddresses: ["jan@example.com"] },
      Content: { Raw: { Data: expect.any(Uint8Array) } },
      ConfigurationSetName: "app",
      EmailTags: [{ Name: "template", Value: "users_welcome" }],
    });
  });

  it("passes the context signal object itself as abortSignal", async () => {
    const signal = new AbortController().signal;
    const { message, context } = fixture({}, signal);

    await transport({ configurationSet: "app" }).send(message, context);

    expect(clientSend.mock.calls[0]?.[1]).toEqual({ abortSignal: signal });
    expect(clientSend.mock.calls[0]?.[1].abortSignal).toBe(signal);
  });

  it("puts the Auto-Submitted header and the named sender into the raw MIME", async () => {
    const { message, context } = fixture();

    await transport().send(message, context);

    expect(rawText()).toContain("Auto-Submitted: auto-generated");
    expect(rawText()).toContain("From: Acme <noreply@example.com>");
  });

  it("puts the recipient, subject, reply-to and both bodies into the raw MIME", async () => {
    const { message, context } = fixture({
      message: { replyTo: "support@example.com" },
    });

    await transport().send(message, context);

    const raw = rawText();
    expect(raw).toContain("To: jan@example.com");
    expect(raw).toContain("Subject: Test message");
    expect(raw).toContain("Reply-To: support@example.com");
    expect(raw).toContain("<p>Test message</p>");
  });

  it("encodes an attachment into the raw MIME", async () => {
    const { message, context } = fixture({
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

    await transport().send(message, context);

    expect(rawText()).toContain("filename=a.txt");
    expect(rawText()).toContain("aGVsbG8=");
  });

  it("uses the bare address as FromEmailAddress for a sender without a name", async () => {
    const { message, context } = fixture({
      message: { from: { address: "mailer@example.org" } },
    });

    await transport().send(message, context);

    expect(sentInput().FromEmailAddress).toBe("mailer@example.org");
  });

  it("sends the recipient of the message as the only destination", async () => {
    const { message, context } = fixture({
      message: { to: "anna@example.com" },
    });

    await transport().send(message, context);

    expect(sentInput().Destination).toEqual({
      ToAddresses: ["anna@example.com"],
    });
  });

  it("leaves ConfigurationSetName out when no configuration set is configured", async () => {
    const { message, context } = fixture();

    await transport().send(message, context);

    expect(Object.keys(sentInput())).not.toContain("ConfigurationSetName");
    expect(sentInput().EmailTags).toEqual([
      { Name: "template", Value: "users_welcome" },
    ]);
  });

  it("leaves EmailTags out for raw mail without a template id", async () => {
    const { message, context } = fixture({ context: { templateId: null } });

    await transport({ configurationSet: "app" }).send(message, context);

    expect(Object.keys(sentInput())).not.toContain("EmailTags");
    expect(sentInput().ConfigurationSetName).toBe("app");
  });

  it("reads the configuration set on each send", async () => {
    let configurationSet: string | undefined = "first";
    const live = createSesTransport({
      client: async () => fakeClient,
      settings: () => ({ configurationSet }),
    });
    const { message, context } = fixture();

    await live.send(message, context);
    configurationSet = "second";
    await live.send(message, context);

    expect(sentInput(0).ConfigurationSetName).toBe("first");
    expect(sentInput(1).ConfigurationSetName).toBe("second");
  });

  it("returns a null id when SES answers without a MessageId", async () => {
    clientSend.mockResolvedValue({});
    const { message, context } = fixture();

    await expect(transport().send(message, context)).resolves.toEqual({
      id: null,
    });
  });
});

describe("createSesTransport size limit", () => {
  it("rejects a raw message over maxRawBytes as permanent MessageTooLarge without calling SES", async () => {
    const { message, context } = fixture();

    const thrown = await rejection(
      transport({ maxRawBytes: 100 }).send(message, context),
    );

    expect(thrown).toBeInstanceOf(MailTransportError);
    expect(thrown).toMatchObject({
      permanent: true,
      status: "MessageTooLarge",
    });
    expect(clientSend).not.toHaveBeenCalled();
  });

  it("sends a raw message exactly at maxRawBytes and refuses one byte less", async () => {
    const { message, context } = fixture();
    await transport().send(message, context);
    const size = (sentInput(0).Content as { Raw: { Data: Uint8Array } }).Raw
      .Data.byteLength;

    await expect(
      transport({ maxRawBytes: size }).send(message, context),
    ).resolves.toEqual({ id: "0100-abc" });
    const thrown = await rejection(
      transport({ maxRawBytes: size - 1 }).send(message, context),
    );

    expect(thrown).toMatchObject({
      permanent: true,
      status: "MessageTooLarge",
    });
    expect(clientSend).toHaveBeenCalledTimes(2);
  });

  it("sends a normal message under the default limit", async () => {
    const { message, context } = fixture();

    await expect(transport().send(message, context)).resolves.toEqual({
      id: "0100-abc",
    });
  });

  it("sets the default SES raw message limit to 40000000 bytes", () => {
    expect(SES_MAX_RAW_MESSAGE_BYTES).toBe(40000000);
  });
});

describe("createSesTransport failures", () => {
  it("rejects a MessageRejected refusal as a permanent MailTransportError with the SES name as status", async () => {
    clientSend.mockRejectedValue(
      sesError(
        "MessageRejected",
        "Email address is not verified. jan@example.com",
      ),
    );
    const { message, context } = fixture();

    const thrown = await rejection(transport().send(message, context));

    expect(thrown).toBeInstanceOf(MailTransportError);
    expect(thrown).toMatchObject({
      permanent: true,
      status: "MessageRejected",
      message: "Email address is not verified. jan@example.com",
    });
  });

  it("hands an aborted signal to SES and rejects the resulting AbortError as transient", async () => {
    clientSend.mockImplementation(async (_command, options) => {
      if (options.abortSignal.aborted) {
        throw abortError();
      }
      return { MessageId: "0100-abc" };
    });
    const controller = new AbortController();
    controller.abort();
    const { message, context } = fixture({}, controller.signal);

    const thrown = await rejection(transport().send(message, context));

    expect(clientSend).toHaveBeenCalledTimes(1);
    expect(clientSend.mock.calls[0]?.[1].abortSignal).toBe(controller.signal);
    expect(thrown).toBeInstanceOf(MailTransportError);
    expect(thrown).toMatchObject({ permanent: false });
  });

  it("rejects a throttling error as transient", async () => {
    clientSend.mockRejectedValue(
      sesError("TooManyRequestsException", "Maximum sending rate exceeded."),
    );
    const { message, context } = fixture();

    const thrown = await rejection(transport().send(message, context));

    expect(thrown).toMatchObject({ permanent: false });
  });
});

describe("sesTagValue", () => {
  it("replaces the dot of a template id with an underscore", () => {
    expect(sesTagValue("users.welcome")).toBe("users_welcome");
  });

  it("keeps hyphens", () => {
    expect(sesTagValue("billing.invoice-sent")).toBe("billing_invoice-sent");
  });

  it("replaces every character outside letters, digits, underscore and hyphen", () => {
    expect(sesTagValue("a@b c/d.e")).toBe("a_b_c_d_e");
  });

  it("keeps a 256-character id unchanged", () => {
    expect(sesTagValue("a".repeat(256))).toBe("a".repeat(256));
  });

  it("cuts a 257-character id to 247 characters, an underscore and the hash prefix", () => {
    expect(sesTagValue("a".repeat(257))).toBe("a".repeat(247) + "_e8d95cc2");
  });

  it("cuts a 300-character id to 256 characters ending with the SHA-256 prefix of the full original id", () => {
    const value = sesTagValue("billing." + "a".repeat(292));

    expect(value).toBe("billing_" + "a".repeat(239) + "_fa963889");
    expect(value).toHaveLength(256);
  });

  it("gives two long ids with the same prefix different tags", () => {
    expect(sesTagValue("billing." + "a".repeat(291) + "b")).toBe(
      "billing_" + "a".repeat(239) + "_10af08aa",
    );
  });

  test.prop([fc.string({ minLength: 1, maxLength: 400, unit: "binary" })])(
    "always returns 1 to 256 characters from letters, digits, underscore and hyphen",
    (templateId) => {
      const value = sesTagValue(templateId);

      expect(value).toMatch(/^[A-Za-z0-9_-]{1,256}$/);
    },
  );

  test.prop([fc.stringMatching(/^[A-Za-z0-9_-]{1,256}$/)])(
    "returns an id that is already a valid tag value unchanged",
    (templateId) => {
      expect(sesTagValue(templateId)).toBe(templateId);
    },
  );

  test.prop([fc.string({ minLength: 1, maxLength: 400 })])(
    "is idempotent",
    (templateId) => {
      const once = sesTagValue(templateId);

      expect(sesTagValue(once)).toBe(once);
    },
  );
});

describe("classifySesError", () => {
  it.each([
    "TooManyRequestsException",
    "LimitExceededException",
    "InternalFailure",
    "InternalServiceErrorException",
    "AbortError",
    "Error",
  ])("classifies %s as transient", (name) => {
    const classified = classifySesError(sesError(name));

    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(false);
  });

  it("classifies a plain Error as transient", () => {
    expect(classifySesError(new Error("x")).permanent).toBe(false);
  });

  it.each([undefined, null, "boom", 42, { name: 7 }])(
    "classifies the non-error value %j as transient",
    (value) => {
      const classified = classifySesError(value);

      expect(classified).toBeInstanceOf(MailTransportError);
      expect(classified.permanent).toBe(false);
    },
  );

  it.each([
    "MessageRejected",
    "MailFromDomainNotVerifiedException",
    "AccountSuspendedException",
    "SendingPausedException",
    "BadRequestException",
    "NotFoundException",
    "UnrecognizedClientException",
    "InvalidSignatureException",
    "AccessDeniedException",
  ])("classifies %s as permanent with the name as status", (name) => {
    const classified = classifySesError(sesError(name));

    expect(classified).toBeInstanceOf(MailTransportError);
    expect(classified.permanent).toBe(true);
    expect(classified.status).toBe(name);
  });

  it("keeps the SES error message", () => {
    expect(
      classifySesError(
        sesError("MessageRejected", "Email address is not verified."),
      ).message,
    ).toBe("Email address is not verified.");
  });

  it("does not treat a name that only contains a permanent name as permanent", () => {
    expect(classifySesError(sesError("MessageRejectedLater")).permanent).toBe(
      false,
    );
    expect(classifySesError(sesError("messagerejected")).permanent).toBe(false);
  });
});
