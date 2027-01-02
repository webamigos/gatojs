"use server";

import { withShareLink } from "@/features/share-links/server";
import {
  failure,
  translateActionResult,
} from "@/shared/lib/commands/command-errors";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import type { OperationResult } from "@/shared/types/common";
import { handleCommandError } from "@/shared/utils/error-handling";
import { answerQuoteSchema } from "../../contracts/answer.schemas";
import type { SavedAnswer } from "../../contracts/answer.types";
import { QUOTE_TARGET } from "../../contracts/shared-quote";
import { answerThroughLink } from "../answer-quote";

async function savedAnswer(
  input: unknown,
): Promise<OperationResult<SavedAnswer>> {
  const values = answerQuoteSchema.safeParse(input);
  if (!values.success) {
    return failure("core.invalid-input");
  }
  try {
    const answer = await withShareLink(
      { token: values.data.token, target: QUOTE_TARGET },
      (link) => answerThroughLink(link, values.data),
    );
    switch (answer.status) {
      case "open":
        return { success: true, data: answer.value };
      case "limited":
        return failure("quotes.too-many-attempts");
      default:
        return failure("quotes.link-closed");
    }
  } catch (error) {
    return handleCommandError(error, { code: "quotes.answer-not-saved" });
  }
}

export async function answerQuote(
  input: unknown,
): Promise<OperationResult<SavedAnswer>> {
  if (!isModuleEnabled("quotes")) {
    return translateActionResult(failure("quotes.link-closed"));
  }
  return translateActionResult(await savedAnswer(input));
}
