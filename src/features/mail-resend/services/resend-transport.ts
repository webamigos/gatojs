import {
  MailTransportError,
  type MailTransport,
  type MailTransportMessage,
} from "@/shared/lib/mail";

type ResendFailure = {
  statusCode: number | null;
  name: string;
  message: string;
};

type ResendClient = {
  emails: {
    send(
      payload: object,
      options?: { idempotencyKey?: string },
    ): Promise<{
      data: { id: string | null } | null;
      error: ResendFailure | null;
    }>;
  };
};

const QUOTE_REQUIRED = /[,;:@()[\]\\]/;
const REQUEST_TIMEOUT_STATUS = 408;
const TOO_MANY_REQUESTS_STATUS = 429;

function isResendFailure(error: unknown): error is ResendFailure {
  return (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error &&
    "message" in error &&
    typeof error.message === "string"
  );
}

function isPermanentStatus(statusCode: number | null): boolean {
  return (
    statusCode !== null &&
    statusCode >= 400 &&
    statusCode < 500 &&
    statusCode !== REQUEST_TIMEOUT_STATUS &&
    statusCode !== TOO_MANY_REQUESTS_STATUS
  );
}

export function classifyResendError(error: unknown): MailTransportError {
  if (error instanceof MailTransportError) {
    return error;
  }
  if (isResendFailure(error)) {
    const name = typeof error.name === "string" ? error.name : undefined;
    return new MailTransportError(error.message, {
      permanent: isPermanentStatus(error.statusCode),
      status:
        error.statusCode === null
          ? undefined
          : [error.statusCode, name].filter(Boolean).join(" "),
      cause: error,
    });
  }
  return new MailTransportError(
    error instanceof Error ? error.message : String(error),
    { permanent: false, cause: error },
  );
}

function formatSender(sender: MailTransportMessage["from"]): string {
  if (sender.name === undefined) {
    return sender.address;
  }
  const name = QUOTE_REQUIRED.test(sender.name)
    ? `"${sender.name.replace(/\\/g, "\\\\")}"`
    : sender.name;
  return `${name} <${sender.address}>`;
}

function resendAttachments(attachments: MailTransportMessage["attachments"]) {
  return attachments.map(({ filename, contentType, content }) => ({
    filename,
    content: Buffer.from(
      content.buffer,
      content.byteOffset,
      content.byteLength,
    ),
    contentType,
  }));
}

function resendPayload(message: MailTransportMessage) {
  return {
    from: formatSender(message.from),
    to: [message.to],
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers: { ...message.headers },
    ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }),
    ...(message.attachments.length === 0
      ? {}
      : { attachments: resendAttachments(message.attachments) }),
  };
}

export function createResendTransport(deps: {
  client: () => Promise<ResendClient>;
}): MailTransport {
  return {
    id: "resend",
    async send(message, context) {
      try {
        const client = await deps.client();
        const { data, error } = await client.emails.send(
          resendPayload(message),
          { idempotencyKey: context.idempotencyKey },
        );
        if (error) {
          throw classifyResendError(error);
        }
        return { id: data?.id ?? null };
      } catch (error) {
        throw classifyResendError(error);
      }
    },
  };
}
