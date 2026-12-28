import { vi } from "vitest";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import type { RegisteredWorkflow } from "../register";
import { sendWaitingDigests } from "../services/jobs/send-waiting-digests";
import { withReminder } from "./reminder-workflow-fixture";
import { inJobOf } from "./transition-world-fixture";
import { invoices } from "./waiting-registry-fixture";

interface DigestRun {
  organizationId: string;
  at: string;
  timezone?: string;
  enqueuedAt?: string;
  signal?: AbortSignal;
}

export async function runDigest({
  organizationId,
  at,
  timezone = "Europe/Warsaw",
  enqueuedAt = at,
  signal,
}: DigestRun): Promise<{ sent: number }> {
  vi.setSystemTime(new Date(at));
  const context = createTestJobContext({
    organizationId,
    timezone,
    enqueuedAt: new Date(enqueuedAt),
  });
  return inJobOf({ organizationId }, () =>
    sendWaitingDigests(
      {},
      signal === undefined ? context : { ...context, signal },
    ),
  );
}

export function remindedInvoices(remindAfterDays: number): RegisteredWorkflow {
  return invoices({ workflow: withReminder(remindAfterDays) });
}
