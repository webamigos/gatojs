import type { LegacyMailConfig } from "./legacy-resend";
import { getResend, getSmtpTransport } from "./providers";
import { formatSender, type SenderAddress } from "./sender";

export type OutgoingAttachment = {
  filename: string;
  content: Buffer;
  contentType: string;
};

export type OutgoingMessage = {
  from: string | SenderAddress;
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  replyTo?: string;
  attachments?: OutgoingAttachment[];
};

function resendAttachments(attachments: OutgoingAttachment[] | undefined): {
  attachments?: { filename: string; content: Buffer }[];
} {
  return attachments === undefined
    ? {}
    : {
        attachments: attachments.map(({ filename, content }) => ({
          filename,
          content,
        })),
      };
}

export async function deliverMessage(
  config: Exclude<LegacyMailConfig, { provider: "console" }>,
  message: OutgoingMessage,
): Promise<{ id: string | null }> {
  if (config.provider === "smtp") {
    const info = await getSmtpTransport(config.transport).sendMail(message);
    return { id: info.messageId ?? null };
  }
  const { attachments, ...rest } = message;
  const response = await getResend(config.apiKey).emails.send({
    ...rest,
    ...resendAttachments(attachments),
    from: formatSender(message.from),
    to: [message.to],
  });
  if (response.error) {
    throw new Error(response.error.message);
  }
  return { id: response.data?.id ?? null };
}
