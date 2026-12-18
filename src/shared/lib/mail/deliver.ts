import { randomUUID } from "node:crypto";
import type { MailConfig } from "@gatojs/env";
import type { ResolvedAttachment } from "./attachments";
import { buildFrom } from "./sender";
import { getMailTransportOverride } from "./tap";
import type {
  MailTransport,
  MailTransportContext,
  MailTransportMessage,
} from "./transport";
import { transportFor } from "./transports";

const AUTO_SUBMITTED_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "Auto-Submitted": "auto-generated",
});

export type MailParts = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  senderName?: string;
};

export type MailContextInput = Pick<
  MailTransportContext,
  "templateId" | "sensitive" | "delivery"
> &
  Partial<Pick<MailTransportContext, "idempotencyKey" | "attempt" | "signal">>;

export function transportMessage(
  emailFrom: string,
  parts: MailParts,
  attachments: readonly ResolvedAttachment[],
): MailTransportMessage {
  return {
    from: buildFrom(emailFrom, parts.senderName),
    to: parts.to,
    ...(parts.replyTo === undefined ? {} : { replyTo: parts.replyTo }),
    subject: parts.subject,
    html: parts.html,
    text: parts.text,
    headers: AUTO_SUBMITTED_HEADERS,
    attachments: attachments.map(({ filename, contentType, content }) => ({
      filename,
      contentType,
      content,
    })),
  };
}

export function transportContext(
  input: MailContextInput,
): MailTransportContext {
  return {
    templateId: input.templateId,
    sensitive: input.sensitive,
    delivery: input.delivery,
    idempotencyKey: input.idempotencyKey ?? randomUUID(),
    attempt: input.attempt ?? 1,
    signal: input.signal ?? new AbortController().signal,
  };
}

export function selectTransport(
  config: MailConfig,
  transports: ReadonlyMap<string, MailTransport>,
): MailTransport | null {
  const override = getMailTransportOverride();
  if (override !== null) {
    return override;
  }
  return config.provider === "console"
    ? null
    : transportFor(config, transports);
}

export function deliverThroughTransport(
  transport: MailTransport,
  message: MailTransportMessage,
  context: MailTransportContext,
): Promise<{ id: string | null }> {
  return transport.send(message, context);
}
