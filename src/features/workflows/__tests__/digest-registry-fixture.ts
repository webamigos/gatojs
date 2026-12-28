import { z } from "zod";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import {
  JobPayloadError,
  type JobOutboxEntry,
  type JobRuntime,
} from "@/shared/lib/jobs/runtime";
import type { WorkflowTransaction } from "../define-workflow";
import { MESSAGES } from "./request-intl-fixture";
import { waitingConfig } from "./waiting-access-fixture";
import { waitingRegistry } from "./waiting-registry-fixture";

export const QUEUED_MAIL = "queued-mail";

export interface QueuedMail {
  organizationId: string | null;
  to: string;
  subject: string;
  html: string;
  text: string;
}

export const mailQueue = {
  failsFor: new Set<string>(),
  failsOnceFor: new Set<string>(),
  beforeMail: async (): Promise<void> => undefined,
  reset(): void {
    mailQueue.failsFor.clear();
    mailQueue.failsOnceFor.clear();
    mailQueue.beforeMail = async () => undefined;
  },
};

function mailOf({ organizationId, envelope }: JobOutboxEntry): QueuedMail {
  const { to, subject, html, text } = envelope.payload as Record<
    string,
    string
  >;
  return { organizationId, to, subject, html, text } as QueuedMail;
}

const MAX_ENVELOPE_BYTES = 65_536;

// WHY: the mail is a row written with the given transaction, as in the outbox of the jobs module,
// so a mail of a transaction that is rolled back disappears here too.
export const mailRuntime: JobRuntime = {
  via: "outbox",
  async enqueue(entry, { tx }) {
    if (tx === undefined) {
      throw new Error("the mail must join the transaction");
    }
    const mail = mailOf(entry);
    if (
      Buffer.byteLength(JSON.stringify(entry.envelope)) > MAX_ENVELOPE_BYTES
    ) {
      throw new JobPayloadError("the mail is too large", "too-large");
    }
    await mailQueue.beforeMail();
    if (
      mailQueue.failsFor.has(mail.to) ||
      mailQueue.failsOnceFor.delete(mail.to)
    ) {
      throw new Error("the queue is down");
    }
    const { id } = await (tx as WorkflowTransaction).verification.create({
      data: {
        identifier: QUEUED_MAIL,
        value: JSON.stringify(mail),
        expiresAt: new Date("2100-01-01T00:00:00.000Z"),
      },
      select: { id: true },
    });
    return { outboxId: id, duplicate: false };
  },
};

export const mailJobs = {
  module: "jobs",
  value: {
    "jobs.send-mail": {
      scope: "organization",
      payload: z.object({
        to: z.string(),
        subject: z.string(),
        html: z.string(),
        text: z.string(),
        templateId: z.string().optional(),
      }),
      run: () => undefined,
    },
  },
};

function loadersOf(messages: Record<string, Record<string, unknown>>) {
  return Object.entries(messages).map(([key, texts]) => ({
    key,
    load: async () => texts,
  }));
}

export function digestRegistry() {
  return {
    ...waitingRegistry(),
    gatoConfig: waitingConfig,
    moduleJobs: [mailJobs],
    jobRuntimes: [mailRuntime],
    coreMessages: { pl: async () => corePl, en: async () => coreEn },
    moduleMessages: { pl: loadersOf(MESSAGES.pl), en: loadersOf(MESSAGES.en) },
    messageNamespaces: ["requests", "invoices", "workflows"],
    projectMessageOverrides: null,
  };
}
