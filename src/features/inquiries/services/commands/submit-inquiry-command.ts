"use server";

import {
  failure,
  translateActionResult,
} from "@/shared/lib/commands/command-errors";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";
import { submitInquirySchema } from "../../contracts/inquiry.schemas";
import { submitInquiry } from "../submit-inquiry";
import { withInquiryForm } from "../with-inquiry-form";

async function sentInquiry(
  address: unknown,
  input: unknown,
): Promise<OperationResult<void>> {
  const values = submitInquirySchema.safeParse(input);
  try {
    const answer = await withInquiryForm(address, async (form) =>
      values.success
        ? submitInquiry(form, values.data)
        : failure("core.invalid-input"),
    );
    return answer.status === "open"
      ? answer.value
      : failure("inquiries.form-closed");
  } catch (error) {
    return handleCommandError(error, { code: "inquiries.save-failed" });
  }
}

export async function submitInquiryCommand(
  address: unknown,
  input: unknown,
): Promise<OperationResult<void>> {
  if (!isModuleEnabled("inquiries")) {
    return translateActionResult(failure("inquiries.form-closed"));
  }
  return translateActionResult(await sentInquiry(address, input));
}
