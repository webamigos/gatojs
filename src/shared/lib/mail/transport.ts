import { MAIL_TRANSPORT_ID_PATTERN } from "@gatojs/env";
import { MailOptionsError } from "./errors";

export const BUILT_IN_MAIL_TRANSPORT_IDS: readonly string[] = [
  "smtp",
  "console",
];

export type MailTransportAttachment = {
  filename: string;
  contentType: string;
  content: Uint8Array;
};

export type MailTransportMessage = {
  from: { address: string; name?: string };
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
  headers: Readonly<Record<string, string>>;
  attachments: readonly MailTransportAttachment[];
};

export type MailTransportContext = {
  templateId: string | null;
  sensitive: boolean;
  delivery: "direct" | "queued";
  idempotencyKey: string;
  attempt: number;
  signal: AbortSignal;
};

export interface MailTransport {
  id: string;
  detectFrom?: string;
  send(
    message: MailTransportMessage,
    context: MailTransportContext,
  ): Promise<{ id: string | null }>;
}

export class MailTransportError extends Error {
  name = "MailTransportError";
  readonly permanent: boolean;
  readonly status: string | undefined;

  constructor(
    message: string,
    options: { permanent: boolean; status?: string; cause?: unknown },
  ) {
    super(message, { cause: options.cause });
    this.permanent = options.permanent;
    this.status = options.status;
  }
}

export function defineMailTransport<T extends MailTransport>(transport: T): T {
  if (!MAIL_TRANSPORT_ID_PATTERN.test(transport.id)) {
    throw new MailOptionsError(
      `mail transport id "${transport.id}": must match ${MAIL_TRANSPORT_ID_PATTERN.source}`,
    );
  }
  if (BUILT_IN_MAIL_TRANSPORT_IDS.includes(transport.id)) {
    throw new MailOptionsError(
      `mail transport id "${transport.id}" is reserved for a built-in transport`,
    );
  }
  return transport;
}
