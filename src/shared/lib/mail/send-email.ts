import type { z } from "zod";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import { appName } from "@/shared/lib/app/identity";
import { refuseInImport } from "@/shared/lib/import/import-side-effect-error";
import { logger } from "@/shared/lib/logger";
import { gatoBrandingOf } from "@/shared/lib/modules/gato-config";
import {
  loadMailAttachmentSources,
  type MailAttachmentSources,
} from "./attachment-sources";
import {
  attachmentBudget,
  checkAttachmentReferences,
  isAttachmentShape,
  isInMemoryAttachment,
  resolveAttachments,
  summarizeAttachments,
  toAttachmentReferences,
  validateAttachments,
  type MailAttachment,
  type ResolvedAttachment,
} from "./attachments";
import {
  deliverThroughTransport,
  selectTransport,
  transportContext,
  transportMessage,
} from "./deliver";
import { createEmailTranslator } from "./email-messages";
import {
  pickMessages,
  type EmailDefinition,
  type EmailTranslator,
} from "./define-email";
import { MailOptionsError, MailPropsError, type MailErrorCode } from "./errors";
import { firstLink } from "./first-link";
import { maskEmail } from "./mask-email";
import { resolveLayoutContext, type MailLayoutContext } from "./layout-context";
import { observeMail } from "./observe";
import { resolveTemplate } from "./override";
import { enqueueMail, type EnqueueMailOutcome } from "./queue";
import { currentOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import { redactAddress } from "./redact";
import { htmlToText, renderEmail } from "./render";
import { isValidSenderName } from "./sender";
import { getMailTap, type CapturedMail } from "./tap";
import type { MailTransport } from "./transport";
import { loadMailTransports, resolveTransportConfig } from "./transports";
import { hasHeaderBreak, isSingleAddress } from "./validate";

const CONSOLE_LINE = "[MAIL] mail provider is console, email not sent";
const FAILURE_LINE = "[MAIL] Failed to send email";
const QUEUE_FALLBACK_LINE = "[MAIL] queued delivery refused, sending directly";
const QUEUE_ERROR_LINE = "[MAIL] Failed to queue email";
const ATTACHMENT_READ_LINE = "[MAIL] Failed to read an attachment";
const ORGANIZATION_MISSING_LINE =
  "[MAIL] organization not found, sending without organization branding";
const ORGANIZATION_ERROR_LINE =
  "[MAIL] Failed to load the organization name, sending without it";
const DELIVERY_MODES = ["auto", "queued", "direct"] as const;
const DIRECT_SEND_TIMEOUT_MS = 30_000;
const DIRECT_TIMEOUT_LINE = "[MAIL] Direct send timed out";

export type MailDelivery = (typeof DELIVERY_MODES)[number];

type CommonInput = {
  to: string;
  locale?: Locale;
  sensitive?: boolean;
  attachments?: readonly MailAttachment[];
  delivery?: MailDelivery;
  idempotencyKey?: string;
  tx?: unknown;
  organizationId?: string;
  replyTo?: string;
  senderName?: string;
};

export type SendEmailInput<S extends z.ZodType = z.ZodType> = (
  | { template: EmailDefinition<S, unknown>; props: z.input<S> }
  | { subject: string; trustedHtml: string; html?: never; text?: string }
) &
  CommonInput;

export type SendEmailResult =
  | { ok: true; queued: false; id: string | null }
  | { ok: true; queued: true; id: null }
  | { ok: false; code: MailErrorCode };

type ComposedMessage = {
  subject: string;
  html: string;
  text: string;
  templateId: string | null;
};

export function isSensitive(
  template: { sensitive?: boolean } | undefined,
  input: { sensitive?: boolean },
): boolean {
  return template?.sensitive === true || input.sensitive === true;
}

function failed(code: MailErrorCode): SendEmailResult {
  return { ok: false, code };
}

function assertKnownLocale(locale: Locale): void {
  if (!locales.includes(locale)) {
    throw new MailOptionsError(`Unknown mail locale "${String(locale)}"`);
  }
}

function describeIssues(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.code}`)
    .join("; ");
}

async function loadOrganizationNameOrNull(
  organizationId: string,
): Promise<string | null> {
  try {
    const { loadOrganizationName } = await import("./organization-branding");
    const name = await loadOrganizationName(organizationId);
    if (name === null) {
      logger.warn(ORGANIZATION_MISSING_LINE, { organizationId });
    }
    return name;
  } catch (error) {
    logger.error(ORGANIZATION_ERROR_LINE, {
      organizationId,
      err: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
}

async function loadLayoutContext(
  locale: Locale,
  organizationName: string | null,
): Promise<MailLayoutContext> {
  // WHY: @/env and the server registry load subscribers that import this file.
  const [{ env }, { gatoConfig }] = await Promise.all([
    import("@/env"),
    import("@/server-registry.generated"),
  ]);
  return resolveLayoutContext({
    locale,
    organizationName,
    branding: gatoBrandingOf(gatoConfig),
    appUrl: env.APP_URL,
    projectName: appName(),
  });
}

async function translatorFor(
  id: string,
  locale: Locale,
  loadMessages: (locale: Locale) => Promise<Record<string, unknown>>,
): Promise<EmailTranslator> {
  try {
    return createEmailTranslator({
      id,
      locale,
      messages: await loadMessages(locale),
    });
  } catch (error) {
    return () => {
      throw error;
    };
  }
}

async function composeFromTemplate<S extends z.ZodType>(
  original: EmailDefinition<S, unknown>,
  template: EmailDefinition<S, unknown>,
  rawProps: z.input<S>,
  locale: Locale,
  organizationId: string | undefined,
): Promise<ComposedMessage> {
  const parsed = original.props.safeParse(rawProps);
  if (!parsed.success) {
    throw new MailPropsError(
      `Invalid props for email ${original.id}: ${describeIssues(parsed.error.issues)}`,
    );
  }
  const organizationName =
    organizationId === undefined
      ? null
      : await loadOrganizationNameOrNull(organizationId);
  // WHY: the server registry loads subscribers that import this file, so it is read lazily.
  const { loadMessages } = await import("@/i18n/load-messages");
  const t = await translatorFor(original.id, locale, loadMessages);
  const context = {
    locale,
    props: parsed.data as z.output<S>,
    messages:
      template.messages === undefined
        ? undefined
        : pickMessages(template.messages, locale),
    t,
    organizationName,
  };
  const layout = await loadLayoutContext(locale, organizationName);
  const rendered = await renderEmail(template.render(context), layout);
  return {
    subject: template.subject(context),
    html: rendered.html,
    text: template.text?.(context) ?? rendered.text,
    templateId: original.id,
  };
}

async function composeRaw(input: {
  subject: string;
  trustedHtml: string;
  text?: string;
}): Promise<ComposedMessage> {
  return {
    subject: input.subject,
    html: input.trustedHtml,
    text: input.text ?? (await htmlToText(input.trustedHtml)),
    templateId: null,
  };
}

function compose(
  input: SendEmailInput,
  template: EmailDefinition<z.ZodType, unknown> | undefined,
  locale: Locale,
): Promise<ComposedMessage> {
  if ("template" in input && template !== undefined) {
    return composeFromTemplate(
      input.template,
      template,
      input.props,
      locale,
      input.organizationId,
    );
  }
  return composeRaw(input as Extract<SendEmailInput, { trustedHtml: string }>);
}

function logConsole(
  to: string,
  message: ComposedMessage,
  targetEnv: string,
): void {
  logger.info(CONSOLE_LINE, {
    toMasked: maskEmail(to),
    ...(targetEnv === "production" ? {} : { subject: message.subject }),
    ...(message.templateId === null ? {} : { templateId: message.templateId }),
    ...(targetEnv === "local" ? linkField(message.html) : {}),
  });
}

function linkField(html: string): { firstLink?: string } {
  const link = firstLink(html);
  return link === null ? {} : { firstLink: link };
}

type DecidedMail = Omit<CapturedMail, "delivery" | "error">;

type SenderOptions = { replyTo?: string; senderName?: string };

function senderOptionsOf(input: SenderOptions): SenderOptions {
  return {
    ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
    ...(input.senderName === undefined ? {} : { senderName: input.senderName }),
  };
}

function assertDeliveryOptions(
  input: SendEmailInput,
  sensitive: boolean,
): void {
  if (
    input.delivery !== undefined &&
    !DELIVERY_MODES.includes(input.delivery)
  ) {
    throw new MailOptionsError(
      `Unknown mail delivery "${String(input.delivery)}"`,
    );
  }
  if (
    input.organizationId !== undefined &&
    (typeof input.organizationId !== "string" || input.organizationId === "")
  ) {
    throw new MailOptionsError("organizationId must be a non-empty string");
  }
  const scopedOrganization = currentOrganizationScope();
  if (
    scopedOrganization !== undefined &&
    input.organizationId !== undefined &&
    input.organizationId !== scopedOrganization
  ) {
    throw new MailOptionsError(
      "organizationId differs from the active organization scope",
    );
  }
  if (sensitive && input.delivery === "queued") {
    throw new MailOptionsError("Sensitive mail is never queued");
  }
}

function attachmentsOf(input: SendEmailInput): readonly MailAttachment[] {
  const attachments = input.attachments ?? [];
  if (!Array.isArray(attachments) || !attachments.every(isAttachmentShape)) {
    throw new MailOptionsError(
      "attachments take { filename, contentType, content } or a source reference",
    );
  }
  if (input.delivery === "queued" && attachments.some(isInMemoryAttachment)) {
    throw new MailOptionsError(
      "In-memory attachments are never queued; use a source reference",
    );
  }
  return attachments;
}

async function sourcesFor(
  attachments: readonly MailAttachment[],
): Promise<MailAttachmentSources> {
  return attachments.every(isInMemoryAttachment)
    ? {}
    : loadMailAttachmentSources();
}

async function resolveInputTemplate(
  input: SendEmailInput,
): Promise<EmailDefinition<z.ZodType, unknown> | undefined> {
  if (!("template" in input)) {
    return undefined;
  }
  // WHY: the server registry loads subscribers that import this file, so it is read lazily.
  const { gatoConfig } = await import("@/server-registry.generated");
  return resolveTemplate(input.template, gatoConfig);
}

function refuseSenderOptions(input: SenderOptions): MailErrorCode | null {
  if (input.replyTo !== undefined && !isSingleAddress(input.replyTo)) {
    return "mail.invalid-recipient";
  }
  if (input.senderName !== undefined && !isValidSenderName(input.senderName)) {
    return "mail.invalid-header";
  }
  return null;
}

function queueFailureCode(outcome: EnqueueMailOutcome): MailErrorCode {
  return !outcome.queued && outcome.reason === "too-large"
    ? "mail.too-large"
    : "mail.queue-failed";
}

function warnsOnFallback(outcome: EnqueueMailOutcome): boolean {
  return (
    !outcome.queued &&
    (outcome.reason === "unknown-job" || outcome.reason === "refused")
  );
}

async function tryEnqueue(
  mail: DecidedMail,
  input: SendEmailInput,
  attachments: readonly MailAttachment[],
): Promise<EnqueueMailOutcome | null> {
  try {
    return await enqueueMail(
      {
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        templateId: mail.templateId,
        ...senderOptionsOf(input),
        attachments: toAttachmentReferences(attachments),
      },
      {
        organizationId: mail.organizationId,
        idempotencyKey: input.idempotencyKey,
        tx: input.tx,
      },
    );
  } catch (error) {
    logger.error(QUEUE_ERROR_LINE, {
      toMasked: maskEmail(mail.to),
      ...(mail.templateId === null ? {} : { templateId: mail.templateId }),
      ...(mail.organizationId === null
        ? {}
        : { organizationId: mail.organizationId }),
      err: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
}

function queuedResult(
  mail: DecidedMail,
  error: MailErrorCode | null,
): SendEmailResult {
  observeMail({ ...mail, delivery: "queued", error });
  return error === null ? { ok: true, queued: true, id: null } : failed(error);
}

async function resolveOrRefuse(
  mail: DecidedMail,
  attachments: readonly MailAttachment[],
  sources: MailAttachmentSources,
  maxMessageBytes: number,
): Promise<ResolvedAttachment[] | MailErrorCode> {
  try {
    return await resolveAttachments(
      attachments,
      mail.organizationId,
      sources,
      attachmentBudget(mail, maxMessageBytes),
    );
  } catch (error) {
    logger.error(ATTACHMENT_READ_LINE, {
      toMasked: maskEmail(mail.to),
      ...(mail.templateId === null ? {} : { templateId: mail.templateId }),
      ...(mail.organizationId === null
        ? {}
        : { organizationId: mail.organizationId }),
      err: error instanceof Error ? error.name : "unknown",
    });
    return "mail.attachment-read-failed";
  }
}

function providerFailed(
  mail: DecidedMail,
  delivery: CapturedMail["delivery"],
  error: unknown,
  transportId: string | null,
): SendEmailResult {
  logger.error(FAILURE_LINE, {
    toMasked: maskEmail(mail.to),
    ...(mail.templateId === null ? {} : { templateId: mail.templateId }),
    ...(mail.organizationId === null
      ? {}
      : { organizationId: mail.organizationId }),
    err: redactAddress(error, mail.to),
  });
  observeMail(
    { ...mail, delivery, error: "mail.provider-failed" },
    transportId,
  );
  return failed("mail.provider-failed");
}

function timeoutSignal(milliseconds: number): {
  signal: AbortSignal;
  clear: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(
    () =>
      controller.abort(new DOMException("mail send timed out", "TimeoutError")),
    milliseconds,
  );
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

class DirectSendTimeoutError extends Error {
  name = "DirectSendTimeoutError";
}

function beforeDeadline<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DirectSendTimeoutError());
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function directSendTimedOut(
  mail: DecidedMail,
  delivery: CapturedMail["delivery"],
  transportId: string,
): SendEmailResult {
  logger.error(DIRECT_TIMEOUT_LINE, {
    toMasked: maskEmail(mail.to),
    ...(mail.templateId === null ? {} : { templateId: mail.templateId }),
    ...(mail.organizationId === null
      ? {}
      : { organizationId: mail.organizationId }),
    transport: transportId,
    timeoutMs: DIRECT_SEND_TIMEOUT_MS,
  });
  observeMail(
    { ...mail, delivery, error: "mail.provider-failed" },
    transportId,
  );
  return failed("mail.provider-failed");
}

async function deliverDirectly(
  mail: DecidedMail,
  sender: SenderOptions,
  attachments: readonly MailAttachment[],
  sources: MailAttachmentSources,
): Promise<SendEmailResult> {
  // WHY: @/env re-exports the server registry, which loads subscribers that import this file.
  const { env } = await import("@/env");
  const { transports, descriptors } = await loadMailTransports();
  const config = resolveTransportConfig(env, descriptors);
  const delivery =
    config.provider === "console" && config.explicit ? "console" : "direct";
  const resolved = await resolveOrRefuse(
    mail,
    attachments,
    sources,
    env.MAIL_MAX_MESSAGE_BYTES,
  );
  if (typeof resolved === "string") {
    observeMail({ ...mail, delivery, error: resolved });
    return failed(resolved);
  }
  const tap = getMailTap();
  if (tap !== null) {
    observeMail({ ...mail, delivery, error: tap.failWith });
    return tap.failWith === null
      ? { ok: true, queued: false, id: null }
      : failed(tap.failWith);
  }
  let transport: MailTransport | null;
  try {
    transport = selectTransport(config, transports);
  } catch (error) {
    return providerFailed(mail, delivery, error, null);
  }
  if (transport === null) {
    logConsole(mail.to, mail, env.TARGET_ENV);
    observeMail({ ...mail, delivery, error: null });
    return { ok: true, queued: false, id: null };
  }
  const timeout = timeoutSignal(DIRECT_SEND_TIMEOUT_MS);
  try {
    const sending = deliverThroughTransport(
      transport,
      transportMessage(
        env.EMAIL_FROM,
        {
          to: mail.to,
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
          ...sender,
        },
        resolved,
      ),
      transportContext({
        templateId: mail.templateId,
        sensitive: mail.sensitive,
        delivery: "direct",
        signal: timeout.signal,
      }),
    );
    const delivered = await beforeDeadline(sending, timeout.signal);
    observeMail({ ...mail, delivery, error: null }, transport.id);
    return { ok: true, queued: false, id: delivered.id };
  } catch (error) {
    if (error instanceof DirectSendTimeoutError) {
      return directSendTimedOut(mail, delivery, transport.id);
    }
    return providerFailed(mail, delivery, error, transport.id);
  } finally {
    timeout.clear();
  }
}

export async function sendEmail<S extends z.ZodType>(
  input: SendEmailInput<S>,
): Promise<SendEmailResult> {
  refuseInImport("sendEmail");
  const locale = input.locale ?? defaultLocale;
  assertKnownLocale(locale);
  if ("html" in input) {
    throw new MailOptionsError(
      'Raw mail takes "trustedHtml"; the "html" field was renamed',
    );
  }
  const template = await resolveInputTemplate(input);
  const sensitive =
    isSensitive("template" in input ? input.template : undefined, input) ||
    template?.sensitive === true;
  assertDeliveryOptions(input as SendEmailInput, sensitive);
  const attachments = attachmentsOf(input as SendEmailInput);
  if (!isSingleAddress(input.to)) {
    return failed("mail.invalid-recipient");
  }
  const refused = refuseSenderOptions(input);
  if (refused !== null) {
    return failed(refused);
  }
  const attachmentRefusal = validateAttachments(attachments);
  if (attachmentRefusal !== null) {
    return failed(attachmentRefusal);
  }
  const sources = await sourcesFor(attachments);
  const referenceRefusal = checkAttachmentReferences(
    attachments,
    input.organizationId ?? null,
    sources,
  );
  if (referenceRefusal !== null) {
    return failed(referenceRefusal);
  }
  const message = await compose(input as SendEmailInput, template, locale);
  if (message.subject === "" || hasHeaderBreak(message.subject)) {
    return failed("mail.invalid-header");
  }
  const mail: DecidedMail = {
    templateId: message.templateId,
    props: "template" in input ? input.props : null,
    locale,
    to: input.to,
    subject: message.subject,
    html: message.html,
    text: message.text,
    sensitive,
    organizationId: input.organizationId ?? null,
    replyTo: input.replyTo ?? null,
    ...(attachments.length === 0
      ? {}
      : { attachments: sensitive ? [] : summarizeAttachments(attachments) }),
  };
  const sender = senderOptionsOf(input);
  const delivery = input.delivery ?? "auto";
  if (
    sensitive ||
    delivery === "direct" ||
    attachments.some(isInMemoryAttachment)
  ) {
    return deliverDirectly(mail, sender, attachments, sources);
  }
  const outcome = await tryEnqueue(mail, input as SendEmailInput, attachments);
  if (outcome === null) {
    return queuedResult(mail, "mail.queue-failed");
  }
  if (outcome.queued) {
    return queuedResult(mail, null);
  }
  if (
    delivery === "queued" ||
    input.tx !== undefined ||
    input.idempotencyKey !== undefined
  ) {
    return queuedResult(mail, queueFailureCode(outcome));
  }
  if (warnsOnFallback(outcome)) {
    logger.warn(QUEUE_FALLBACK_LINE, {
      ...(mail.templateId === null ? {} : { templateId: mail.templateId }),
      reason: outcome.reason,
    });
  }
  return deliverDirectly(mail, sender, attachments, sources);
}
