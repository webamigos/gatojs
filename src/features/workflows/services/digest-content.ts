import IntlMessageFormat from "intl-messageformat";
import { env } from "@/env";
import { defaultLocale } from "@/i18n/config";
import { loadMessages } from "@/i18n/load-messages";
import type { WaitingDigestProps } from "../contracts/waiting-digest.schemas";
import type { RegisteredWorkflow } from "../register";
import { waitingDays, type EnteredWindow } from "./digest-window";
import { messageAt } from "./message-at";
import { registeredWorkflows } from "./registry";
import type { WaitingRecords } from "./waiting-records";

const MAX_LISTED = 10;
const MAX_LABEL_LENGTH = 200;

export type WorkflowKinds = ReadonlyMap<string, string>;

function kindOf(
  { workflow, labelKey }: RegisteredWorkflow,
  messages: Record<string, unknown>,
): string {
  const path = `${workflow.module}.${labelKey}`;
  const message = messageAt(messages, path);
  return typeof message === "string"
    ? String(new IntlMessageFormat(message, defaultLocale).format())
    : path;
}

export async function workflowKinds(): Promise<WorkflowKinds> {
  const [entries, messages] = await Promise.all([
    registeredWorkflows(),
    loadMessages(defaultLocale),
  ]);
  return new Map(
    entries.map((entry) => [entry.workflow.key, kindOf(entry, messages)]),
  );
}

function shortLabel(label: string): string {
  if (label.length <= MAX_LABEL_LENGTH) {
    return label;
  }
  const kept = label.slice(0, MAX_LABEL_LENGTH - 1);
  return `${kept.replace(/[\uD800-\uDBFF]$/, "")}…`;
}

function absoluteUrl(path: string): string {
  return `${env.APP_URL.replace(/\/$/, "")}${path}`;
}

export function digestContent(
  { rows, limited, incomplete }: WaitingRecords,
  { now, timezone }: EnteredWindow,
  kinds: WorkflowKinds,
): WaitingDigestProps {
  return {
    total: limited ? null : rows.length,
    records: rows
      .slice(0, MAX_LISTED)
      .map(({ workflow, label, href, since }) => ({
        kind: kinds.get(workflow) ?? workflow,
        label: shortLabel(label),
        days: waitingDays(since, now, timezone),
        url: absoluteUrl(href),
      })),
    incomplete,
    listUrl: absoluteUrl("/waiting"),
  };
}
