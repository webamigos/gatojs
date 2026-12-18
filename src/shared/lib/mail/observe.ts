import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import type { MailEntryData } from "@/shared/lib/devtools/kinds";
import { maskEmail } from "./mask-email";
import { getMailTap, type CapturedMail } from "./tap";

function toDevtoolsEntry(
  entry: CapturedMail,
  transport: string | null,
): MailEntryData {
  return {
    templateId: entry.templateId,
    to: maskEmail(entry.to),
    subject: entry.subject,
    locale: entry.locale,
    delivery: entry.delivery,
    transport,
    organizationId: entry.organizationId,
    sensitive: entry.sensitive,
    html: entry.sensitive ? null : entry.html,
    attachments: entry.attachments ?? [],
    error: entry.error,
  };
}

export function observeMail(
  entry: CapturedMail,
  transport: string | null = null,
): void {
  getMailTap()?.record(entry);
  devtoolsProbe.record("devtools.mail", () =>
    toDevtoolsEntry(entry, transport),
  );
}
