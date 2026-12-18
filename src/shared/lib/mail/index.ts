export { defineEmail, pickMessages, resolveMailLocale } from "./define-email";
export type {
  EmailContext,
  EmailDefinition,
  EmailMessages,
  LocalizedMessages,
} from "./define-email";
export { overrideEmail } from "./override";
// WHY: @/env re-exports the server registry, which loads module email templates that call
// defineEmail while this file is still evaluating. define-email must come first.
export { sendEmail } from "./send-email";
export type {
  MailDelivery,
  SendEmailInput,
  SendEmailResult,
} from "./send-email";
export { deliverQueuedMail } from "./deliver-queued";
export type { QueuedMailMessage, QueuedMailOutcome } from "./deliver-queued";
export { buildRawMailMessage } from "./raw-message";
export { formatSender } from "./sender";
export { MailTransportError, defineMailTransport } from "./transport";
export type {
  MailTransport,
  MailTransportContext,
  MailTransportMessage,
} from "./transport";
export {
  MAIL_ERROR_CODES,
  MAIL_ERROR_MESSAGE_KEYS,
  MailOptionsError,
  MailPropsError,
} from "./errors";
export type { MailErrorCode } from "./errors";
export { localeFromRequest } from "./request-locale";
export {
  MailAttachmentForbiddenError,
  MailAttachmentTooLargeError,
  defineMailAttachmentSource,
} from "./attachment-sources";
export type {
  MailAttachmentReadBudget,
  MailAttachmentReference,
  MailAttachmentSource,
} from "./attachment-sources";
export { MAIL_ATTACHMENT_TYPES } from "./attachments";
export type { MailAttachment } from "./attachments";
