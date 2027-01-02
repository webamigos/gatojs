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

export async function submitInquiryCommand(
  address: unknown,
  input: unknown,
): Promise<OperationResult<void>> {
  throw new Error("not implemented");
}
