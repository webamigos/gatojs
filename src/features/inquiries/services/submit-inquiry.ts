import { failure } from "@/shared/lib/commands/command-errors";
import { logger } from "@/shared/lib/logger";
import type { OperationResult } from "@/shared/types/common";
import type { NewInquiry } from "../contracts/inquiry.types";
import {
  wrongAnswers,
  type SubmitInquiryValues,
} from "../contracts/inquiry.schemas";
import { checkInquiry } from "../inquiry-check";
import { isOverLimit } from "./inquiry-limits";
import { isRobot } from "./robot-check";
import { saveInquiry } from "./save-inquiry";
import { visitorAddress } from "./visitor-address";
import type { OpenInquiryForm } from "./with-inquiry-form";

// WHY: a rejected robot must not learn that it was rejected.
const SENT = { success: true } as const;

async function isRejected(inquiry: NewInquiry): Promise<boolean> {
  try {
    return (await checkInquiry(inquiry)) === "reject";
  } catch (error) {
    // WHY: the message of this error can repeat what the visitor typed, so only its name is logged.
    logger.warn("The check of an inquiry failed, so the inquiry was saved", {
      formId: inquiry.formId,
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return false;
  }
}

export async function submitInquiry(
  form: OpenInquiryForm,
  { version, openedAt, trap, hasConsent, ...answers }: SubmitInquiryValues,
): Promise<OperationResult<void>> {
  if (version !== form.version) {
    return failure("core.record-changed");
  }
  if (wrongAnswers(form, { ...answers, hasConsent }).length > 0) {
    return failure("core.invalid-input");
  }
  if (isRobot({ trap, openedAt, now: Date.now() })) {
    return SENT;
  }
  if (await isOverLimit(form.id, await visitorAddress())) {
    return failure("inquiries.too-many");
  }
  const inquiry = { formId: form.id, ...answers };
  if (!(await isRejected(inquiry))) {
    await saveInquiry(form, inquiry);
  }
  return SENT;
}
