import { resolveMailConfig } from "@gatojs/env";
import { logger } from "@/shared/lib/logger";
import {
  loadMailAttachmentSources,
  type MailAttachmentReference,
} from "./attachment-sources";
import {
  attachmentBudget,
  resolveAttachments,
  validateAttachments,
  type ResolvedAttachment,
} from "./attachments";
import {
  deliverThroughTransport,
  selectTransport,
  transportContext,
  transportMessage,
} from "./deliver";
import type { MailErrorCode } from "./errors";
import { maskEmail } from "./mask-email";
import { redactAddress } from "./redact";
import { isValidSenderName } from "./sender";
import { getMailTap } from "./tap";
import { MailTransportError } from "./transport";
import { loadMailTransports } from "./transports";
import { hasHeaderBreak, isSingleAddress } from "./validate";

const CONSOLE_LINE = "[MAIL] mail provider is console, queued email not sent";

export type QueuedMailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  templateId?: string;
  replyTo?: string;
  senderName?: string;
  attachments?: MailAttachmentReference[];
};

export type QueuedMailOptions = {
  organizationId?: string | null;
  jobId?: string;
  attempt?: number;
  signal?: AbortSignal;
};

export type QueuedMailOutcome =
  | { ok: true }
  | { ok: false; code: MailErrorCode; status?: string; reason?: string };

function providerFailure(error: unknown, to: string): Error {
  const status = error instanceof MailTransportError ? error.status : undefined;
  return new Error(
    `mail provider failed${status === undefined ? "" : ` (${status})`}: ${redactAddress(error, to)}`,
  );
}

function permanentRefusal(
  error: MailTransportError,
  to: string,
): QueuedMailOutcome {
  return {
    ok: false,
    code: "mail.provider-failed",
    ...(error.status === undefined ? {} : { status: error.status }),
    reason: redactAddress(error, to),
  };
}

async function resolveQueuedAttachments(
  message: QueuedMailMessage,
  organizationId: string | null,
  maxMessageBytes: number,
): Promise<ResolvedAttachment[] | MailErrorCode> {
  const references = message.attachments ?? [];
  const refusal = validateAttachments(references);
  if (refusal !== null) {
    return refusal;
  }
  const sources =
    references.length === 0 ? {} : await loadMailAttachmentSources();
  try {
    return await resolveAttachments(
      references,
      organizationId,
      sources,
      attachmentBudget(message, maxMessageBytes),
    );
  } catch (error) {
    throw new Error(
      `mail.attachment-read-failed (${error instanceof Error ? error.name : "unknown"})`,
    );
  }
}

export async function deliverQueuedMail(
  message: QueuedMailMessage,
  options: QueuedMailOptions = {},
): Promise<QueuedMailOutcome> {
  if (!isSingleAddress(message.to)) {
    return { ok: false, code: "mail.invalid-recipient" };
  }
  if (message.subject === "" || hasHeaderBreak(message.subject)) {
    return { ok: false, code: "mail.invalid-header" };
  }
  if (message.replyTo !== undefined && !isSingleAddress(message.replyTo)) {
    return { ok: false, code: "mail.invalid-recipient" };
  }
  if (
    message.senderName !== undefined &&
    !isValidSenderName(message.senderName)
  ) {
    return { ok: false, code: "mail.invalid-header" };
  }
  // WHY: @/env re-exports the server registry, which loads the job handlers that import this file.
  const { env } = await import("@/env");
  const attachments = await resolveQueuedAttachments(
    message,
    options.organizationId ?? null,
    env.MAIL_MAX_MESSAGE_BYTES,
  );
  if (typeof attachments === "string") {
    return { ok: false, code: attachments };
  }
  if (getMailTap() !== null) {
    return { ok: true };
  }
  const { transports, descriptors } = await loadMailTransports();
  const config = resolveMailConfig(env, { mailTransports: descriptors });
  const transport = selectTransport(config, transports);
  if (transport === null) {
    logger.info(CONSOLE_LINE, {
      toMasked: maskEmail(message.to),
      ...(env.TARGET_ENV === "production" ? {} : { subject: message.subject }),
      ...(message.templateId === undefined
        ? {}
        : { templateId: message.templateId }),
    });
    return { ok: true };
  }
  try {
    await deliverThroughTransport(
      transport,
      transportMessage(env.EMAIL_FROM, message, attachments),
      transportContext({
        templateId: message.templateId ?? null,
        sensitive: false,
        delivery: "queued",
        idempotencyKey: options.jobId,
        attempt: options.attempt,
        signal: options.signal,
      }),
    );
  } catch (error) {
    if (error instanceof MailTransportError && error.permanent) {
      return permanentRefusal(error, message.to);
    }
    throw providerFailure(error, message.to);
  }
  return { ok: true };
}
