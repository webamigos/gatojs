import type { SmtpOptions } from "@gatojs/env";
import { getSmtpTransport } from "./providers";
import {
  MailTransportError,
  type MailTransport,
  type MailTransportMessage,
} from "./transport";

const PERMANENT_WITHOUT_RESPONSE_CODE: readonly string[] = [
  "EENVELOPE",
  "EAUTH",
];

type SmtpFailure = { code?: unknown; responseCode?: unknown };

function failureFields(error: unknown): {
  code: string | undefined;
  responseCode: number | undefined;
} {
  const fields: SmtpFailure =
    typeof error === "object" && error !== null ? error : {};
  return {
    code: typeof fields.code === "string" ? fields.code : undefined,
    responseCode:
      typeof fields.responseCode === "number" ? fields.responseCode : undefined,
  };
}

function isPermanent(
  code: string | undefined,
  responseCode: number | undefined,
): boolean {
  if (responseCode === undefined) {
    return PERMANENT_WITHOUT_RESPONSE_CODE.some(
      (permanent) => permanent === code,
    );
  }
  return responseCode >= 500 && responseCode <= 599;
}

function statusOf(
  code: string | undefined,
  responseCode: number | undefined,
): string | undefined {
  const parts = [code, responseCode].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(" ");
}

export function classifySmtpError(error: unknown): MailTransportError {
  const { code, responseCode } = failureFields(error);
  return new MailTransportError(
    error instanceof Error ? error.message : String(error),
    {
      permanent: isPermanent(code, responseCode),
      status: statusOf(code, responseCode),
      cause: error,
    },
  );
}

function nodemailerAttachments(
  attachments: MailTransportMessage["attachments"],
) {
  return attachments.map(({ filename, contentType, content }) => ({
    filename,
    contentType,
    content: Buffer.from(
      content.buffer,
      content.byteOffset,
      content.byteLength,
    ),
  }));
}

function nodemailerMessage(message: MailTransportMessage) {
  return {
    from: message.from,
    to: message.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers: { ...message.headers },
    ...(message.replyTo === undefined ? {} : { replyTo: message.replyTo }),
    ...(message.attachments.length === 0
      ? {}
      : { attachments: nodemailerAttachments(message.attachments) }),
  };
}

export function smtpTransport(settings: string | SmtpOptions): MailTransport {
  return {
    id: "smtp",
    async send(message) {
      try {
        const info = await getSmtpTransport(settings).sendMail(
          nodemailerMessage(message),
        );
        return { id: info.messageId ?? null };
      } catch (error) {
        throw classifySmtpError(error);
      }
    },
  };
}
