import {
  MailAttachmentForbiddenError,
  MailAttachmentTooLargeError,
  type MailAttachmentReadBudget,
  type MailAttachmentReference,
  type MailAttachmentSources,
} from "./attachment-sources";
import type { MailErrorCode } from "./errors";

export type InMemoryMailAttachment = {
  filename: string;
  contentType: string;
  content: Uint8Array;
};

export type MailAttachment = InMemoryMailAttachment | MailAttachmentReference;

export type ResolvedAttachment = InMemoryMailAttachment;

export type AttachmentSummary = { filename: string; contentType: string };

const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const MAIL_ATTACHMENT_TYPES: Readonly<
  Record<string, readonly string[]>
> = {
  "application/pdf": ["pdf"],
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/gif": ["gif"],
  "image/webp": ["webp"],
  "text/plain": ["txt"],
  "text/csv": ["csv"],
  "text/calendar": ["ics"],
  [DOCX_TYPE]: ["docx"],
  [XLSX_TYPE]: ["xlsx"],
};

const MAX_ATTACHMENTS = 10;
const MAX_FILENAME_LENGTH = 255;
// WHY: control, format (bidi overrides, zero-width) and line or paragraph separators
// spoof or break the filename a recipient sees.
const FORBIDDEN_FILENAME_CHARACTER = /[/\\\p{Cc}\p{Cf}\u2028\u2029]/u;

export function isInMemoryAttachment(
  attachment: MailAttachment,
): attachment is InMemoryMailAttachment {
  return "content" in attachment;
}

export function isAttachmentShape(value: unknown): value is MailAttachment {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.filename !== "string" ||
    typeof candidate.contentType !== "string"
  ) {
    return false;
  }
  if ("content" in candidate) {
    return candidate.content instanceof Uint8Array;
  }
  return (
    typeof candidate.source === "string" &&
    typeof candidate.key === "string" &&
    (typeof candidate.organizationId === "string" ||
      candidate.organizationId === null)
  );
}

function hasValidFilename(filename: string): boolean {
  return (
    filename.length > 0 &&
    filename.length <= MAX_FILENAME_LENGTH &&
    !FORBIDDEN_FILENAME_CHARACTER.test(filename)
  );
}

function hasAllowedType(attachment: MailAttachment): boolean {
  if (!Object.hasOwn(MAIL_ATTACHMENT_TYPES, attachment.contentType)) {
    return false;
  }
  const filename = attachment.filename.toLowerCase();
  return MAIL_ATTACHMENT_TYPES[attachment.contentType]!.some((extension) =>
    filename.endsWith(`.${extension}`),
  );
}

function attachmentFailure(attachment: MailAttachment): MailErrorCode | null {
  if (!hasValidFilename(attachment.filename)) {
    return "mail.invalid-header";
  }
  return hasAllowedType(attachment) ? null : "mail.attachment-type";
}

export function validateAttachments(
  list: readonly MailAttachment[],
): MailErrorCode | null {
  if (list.length > MAX_ATTACHMENTS) {
    return "mail.too-large";
  }
  for (const attachment of list) {
    const failure = attachmentFailure(attachment);
    if (failure !== null) {
      return failure;
    }
  }
  return null;
}

export function checkAttachmentReferences(
  list: readonly MailAttachment[],
  organizationId: string | null,
  sources: MailAttachmentSources,
): MailErrorCode | null {
  for (const attachment of list) {
    if (isInMemoryAttachment(attachment)) {
      continue;
    }
    if (attachment.organizationId !== organizationId) {
      return "mail.attachment-forbidden";
    }
    if (!Object.hasOwn(sources, attachment.source)) {
      return "mail.attachments-unsupported";
    }
  }
  return null;
}

async function readReference(
  reference: MailAttachmentReference,
  organizationId: string | null,
  sources: MailAttachmentSources,
  budget: MailAttachmentReadBudget,
): Promise<ResolvedAttachment | MailErrorCode> {
  try {
    const content = await sources[reference.source]!.read(
      reference,
      organizationId,
      budget,
    );
    return content === null
      ? "mail.attachment-not-found"
      : {
          filename: reference.filename,
          contentType: reference.contentType,
          content,
        };
  } catch (error) {
    if (error instanceof MailAttachmentForbiddenError) {
      return "mail.attachment-forbidden";
    }
    if (error instanceof MailAttachmentTooLargeError) {
      return "mail.too-large";
    }
    throw error;
  }
}

async function resolveOne(
  attachment: MailAttachment,
  organizationId: string | null,
  sources: MailAttachmentSources,
  budget: MailAttachmentReadBudget,
): Promise<ResolvedAttachment | MailErrorCode> {
  if (!isInMemoryAttachment(attachment)) {
    return readReference(attachment, organizationId, sources, budget);
  }
  return {
    filename: attachment.filename,
    contentType: attachment.contentType,
    content: attachment.content,
  };
}

export async function resolveAttachments(
  list: readonly MailAttachment[],
  organizationId: string | null,
  sources: MailAttachmentSources,
  budget: MailAttachmentReadBudget,
): Promise<ResolvedAttachment[] | MailErrorCode> {
  const refused = checkAttachmentReferences(list, organizationId, sources);
  if (refused !== null) {
    return refused;
  }
  if (budget.maxBytes < 0) {
    return "mail.too-large";
  }
  const resolved: ResolvedAttachment[] = [];
  let total = 0;
  for (const attachment of list) {
    const outcome = await resolveOne(attachment, organizationId, sources, {
      maxBytes: budget.maxBytes - total,
    });
    if (typeof outcome === "string") {
      return outcome;
    }
    total += outcome.content.byteLength;
    if (total > budget.maxBytes) {
      return "mail.too-large";
    }
    resolved.push(outcome);
  }
  return resolved;
}

export function attachmentBudget(
  message: { html: string; text: string },
  maxMessageBytes: number,
): MailAttachmentReadBudget {
  return {
    maxBytes:
      maxMessageBytes -
      Buffer.byteLength(message.html) -
      Buffer.byteLength(message.text),
  };
}

export function summarizeAttachments(
  list: readonly MailAttachment[],
): AttachmentSummary[] {
  return list.map(({ filename, contentType }) => ({ filename, contentType }));
}

export function toAttachmentReferences(
  list: readonly MailAttachment[],
): MailAttachmentReference[] {
  return list
    .filter(
      (attachment): attachment is MailAttachmentReference =>
        !isInMemoryAttachment(attachment),
    )
    .map(({ filename, contentType, source, key, organizationId }) => ({
      filename,
      contentType,
      source,
      key,
      organizationId,
    }));
}
