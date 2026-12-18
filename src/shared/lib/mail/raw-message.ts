import MailComposer from "nodemailer/lib/mail-composer";
import type { MailTransportMessage } from "./transport";

export async function buildRawMailMessage(
  message: MailTransportMessage,
): Promise<Uint8Array> {
  const raw = await new MailComposer({
    from: message.from,
    to: message.to,
    replyTo: message.replyTo,
    subject: message.subject,
    html: message.html,
    text: message.text,
    headers: { ...message.headers },
    attachments: message.attachments.map(
      ({ filename, contentType, content }) => ({
        filename,
        contentType,
        content: Buffer.from(
          content.buffer,
          content.byteOffset,
          content.byteLength,
        ),
      }),
    ),
  })
    .compile()
    .build();
  return new Uint8Array(raw);
}
