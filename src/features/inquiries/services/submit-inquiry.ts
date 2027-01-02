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

export async function submitInquiry(
  form: OpenInquiryForm,
  { version, openedAt, trap, hasConsent, ...answers }: SubmitInquiryValues,
): Promise<OperationResult<void>> {
  throw new Error("not implemented");
}
