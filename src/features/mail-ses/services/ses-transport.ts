import { createHash } from "node:crypto";
import {
  MailTransportError,
  buildRawMailMessage,
  type MailTransport,
  type MailTransportContext,
  type MailTransportMessage,
} from "@/shared/lib/mail";

export const SES_MAX_RAW_MESSAGE_BYTES = 40_000_000;

const TAG_VALUE_MAX_LENGTH = 256;
const TAG_HASH_LENGTH = 8;
const TAG_VALUE_FORBIDDEN_CHARACTERS = /[^A-Za-z0-9_-]/g;

const PERMANENT_SES_ERRORS: readonly string[] = [
  "MessageRejected",
  "MailFromDomainNotVerifiedException",
  "AccountSuspendedException",
  "SendingPausedException",
  "BadRequestException",
  "NotFoundException",
  "UnrecognizedClientException",
  "InvalidSignatureException",
  "AccessDeniedException",
];

export type SesClient = {
  send(
    command: { input: object },
    options: { abortSignal: AbortSignal },
  ): Promise<{ MessageId?: string }>;
};

export type SesTransportDeps = {
  client: () => Promise<SesClient>;
  settings: () => { configurationSet: string | undefined };
  maxRawBytes?: number;
};

export function sesTagValue(templateId: string): string {
  const sanitized = templateId.replace(TAG_VALUE_FORBIDDEN_CHARACTERS, "_");
  if (sanitized.length <= TAG_VALUE_MAX_LENGTH) {
    return sanitized;
  }
  const hash = createHash("sha256")
    .update(templateId)
    .digest("hex")
    .slice(0, TAG_HASH_LENGTH);
  return `${sanitized.slice(0, TAG_VALUE_MAX_LENGTH - TAG_HASH_LENGTH - 1)}_${hash}`;
}

function errorName(error: unknown): string | undefined {
  const { name } = Object(error) as { name?: unknown };
  return typeof name === "string" ? name : undefined;
}

export function classifySesError(error: unknown): MailTransportError {
  const name = errorName(error);
  return new MailTransportError(
    error instanceof Error ? error.message : String(error),
    {
      permanent: PERMANENT_SES_ERRORS.some((permanent) => permanent === name),
      status: name,
      cause: error,
    },
  );
}

function sendEmailInput(
  message: MailTransportMessage,
  context: MailTransportContext,
  raw: Uint8Array,
  configurationSet: string | undefined,
) {
  return {
    FromEmailAddress: message.from.address,
    Destination: { ToAddresses: [message.to] },
    Content: { Raw: { Data: raw } },
    ...(configurationSet === undefined
      ? {}
      : { ConfigurationSetName: configurationSet }),
    ...(context.templateId === null
      ? {}
      : {
          EmailTags: [
            { Name: "template", Value: sesTagValue(context.templateId) },
          ],
        }),
  };
}

export function createSesTransport(deps: SesTransportDeps): MailTransport {
  const maxRawBytes = deps.maxRawBytes ?? SES_MAX_RAW_MESSAGE_BYTES;
  return {
    id: "ses",
    async send(message, context) {
      const raw = await buildRawMailMessage(message);
      if (raw.byteLength > maxRawBytes) {
        throw new MailTransportError(
          `the raw message is ${raw.byteLength} bytes, over the Amazon SES limit of ${maxRawBytes}`,
          { permanent: true, status: "MessageTooLarge" },
        );
      }
      try {
        const [{ SendEmailCommand: Command }, client] = await Promise.all([
          import("@aws-sdk/client-sesv2"),
          deps.client(),
        ]);
        const { configurationSet } = deps.settings();
        const output = await client.send(
          new Command(sendEmailInput(message, context, raw, configurationSet)),
          { abortSignal: context.signal },
        );
        return { id: output.MessageId ?? null };
      } catch (error) {
        throw classifySesError(error);
      }
    },
  };
}
