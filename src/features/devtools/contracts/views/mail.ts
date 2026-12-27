import {
  isTruncatedData,
  type DevtoolsEntry,
  type MailEntryData,
} from "@/shared/lib/devtools/kinds";

export type MailRow = MailEntryData & { seq: number };

export type MailListItem =
  | { kind: "mail"; seq: number; row: MailRow }
  | { kind: "too-long"; seq: number };

const CUT_AT_THE_END = /\[TRUNCATED \d+\]$/;

const DELIVERIES: readonly unknown[] = ["direct", "queued", "console"];

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isAttachment(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record.filename === "string" &&
    typeof record.contentType === "string"
  );
}

function isMailData(value: unknown): value is MailEntryData {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const data = value as Record<string, unknown>;
  return (
    isNullableString(data.templateId) &&
    typeof data.to === "string" &&
    typeof data.subject === "string" &&
    typeof data.locale === "string" &&
    DELIVERIES.includes(data.delivery) &&
    isNullableString(data.organizationId) &&
    typeof data.sensitive === "boolean" &&
    isNullableString(data.html) &&
    Array.isArray(data.attachments) &&
    data.attachments.every(isAttachment) &&
    isNullableString(data.error) &&
    (data.transport === undefined || isNullableString(data.transport))
  );
}

export function buildMailRows(entries: readonly DevtoolsEntry[]): MailRow[] {
  return entries
    .flatMap((entry) =>
      isMailData(entry.data)
        ? [
            {
              ...entry.data,
              transport: entry.data.transport ?? null,
              seq: entry.seq,
            },
          ]
        : [],
    )
    .sort((a, b) => b.seq - a.seq);
}

export function mailListItems(
  entries: readonly DevtoolsEntry[],
): MailListItem[] {
  const tooLong = entries
    .filter((entry) => isTruncatedData(entry.data))
    .map(({ seq }): MailListItem => ({ kind: "too-long", seq }));
  const mails = buildMailRows(entries).map((row): MailListItem => ({
    kind: "mail",
    seq: row.seq,
    row,
  }));
  return [...mails, ...tooLong].sort((a, b) => b.seq - a.seq);
}

export function isCutHtml(html: string): boolean {
  return CUT_AT_THE_END.test(html);
}
