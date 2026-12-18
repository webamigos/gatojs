import { deliverQueuedMail } from "@/shared/lib/mail";
import { JobFailure, type JobContext } from "@/shared/lib/jobs";
import type { SendMailPayload } from "../contracts/send-mail.schemas";

type SendMailJobContext = Pick<
  JobContext<"organization" | "system">,
  "organizationId" | "jobId" | "attempt" | "signal"
>;

export async function runSendMail(
  payload: SendMailPayload,
  ctx?: SendMailJobContext,
): Promise<void> {
  const outcome = await deliverQueuedMail(payload, {
    organizationId: ctx?.organizationId ?? null,
    jobId: ctx?.jobId,
    attempt: ctx?.attempt,
    signal: ctx?.signal,
  });
  if (!outcome.ok) {
    const status = outcome.status === undefined ? "" : ` (${outcome.status})`;
    const reason = outcome.reason === undefined ? "" : `: ${outcome.reason}`;
    throw new JobFailure(
      `queued mail refused: ${outcome.code}${status}${reason}`,
      {
        retryable: false,
      },
    );
  }
}
