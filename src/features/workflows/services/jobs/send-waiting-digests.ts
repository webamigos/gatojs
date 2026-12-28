import { defaultLocale } from "@/i18n/config";
import { errorNameOf } from "@/shared/lib/error-name";
import { JobFailure, type OrganizationJobContext } from "@/shared/lib/jobs";
import { sendEmail, type MailErrorCode } from "@/shared/lib/mail";
import { prisma } from "@/shared/lib/prisma";
import type { WaitingDigestProps } from "../../contracts/waiting-digest.schemas";
import { waitingDigestEmail } from "../../emails/waiting-digest";
import {
  digestContent,
  workflowKinds,
  type WorkflowKinds,
} from "../digest-content";
import { digestRecipients, type DigestRecipient } from "../digest-recipients";
import { enteredWindow, type EnteredWindow } from "../digest-window";
import { moveLastSent } from "../mail-setting";
import { waitingRecords } from "../waiting-records";

const MAX_COUNTED = 500;

class DigestNotQueuedError extends Error {
  name = "DigestNotQueuedError";

  constructor(readonly reason: MailErrorCode) {
    super(reason);
  }
}

function queueDigest(
  { email, context }: DigestRecipient,
  window: EnteredWindow,
  props: WaitingDigestProps,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    if (!(await moveLastSent(tx, context, window))) {
      return false;
    }
    const result = await sendEmail({
      template: waitingDigestEmail,
      to: email,
      props,
      locale: defaultLocale,
      organizationId: context.organizationId,
      tx,
    });
    if (!result.ok) {
      throw new DigestNotQueuedError(result.code);
    }
    return true;
  });
}

async function sendDigest(
  recipient: DigestRecipient,
  { log }: OrganizationJobContext,
  now: Date,
  kinds: WorkflowKinds,
): Promise<boolean> {
  const { context, lastSentAt } = recipient;
  const window = enteredWindow(lastSentAt, now, context.timezone);
  const waiting = await waitingRecords(context, {
    limit: MAX_COUNTED,
    enteredWithin: window,
  });
  if (waiting.rows.length > 0) {
    return queueDigest(
      recipient,
      window,
      digestContent(waiting, window, kinds),
    );
  }
  if (waiting.limited) {
    log.warn("The records that were read leave nothing for a person", {
      code: "WORKFLOW_DIGEST_LIMIT_REACHED",
      organizationId: context.organizationId,
      userId: context.userId,
    });
  }
  return false;
}

export async function sendWaitingDigests(
  _payload: Record<string, never>,
  job: OrganizationJobContext,
): Promise<{ sent: number }> {
  const now = new Date();
  const recipients = await digestRecipients(job, now);
  const kinds = await workflowKinds();
  let sent = 0;
  let failed = 0;
  for (const recipient of recipients) {
    job.signal.throwIfAborted();
    try {
      sent += (await sendDigest(recipient, job, now, kinds)) ? 1 : 0;
    } catch (error) {
      failed += 1;
      job.log.error("A waiting digest was not sent", {
        code: "WORKFLOW_DIGEST_FAILED",
        userId: recipient.context.userId,
        err: errorNameOf(error),
        ...(error instanceof DigestNotQueuedError && { reason: error.reason }),
      });
    }
  }
  if (failed > 0) {
    throw new JobFailure(
      `${failed} of ${recipients.length} waiting digests were not sent`,
      { retryable: true },
    );
  }
  return { sent };
}
