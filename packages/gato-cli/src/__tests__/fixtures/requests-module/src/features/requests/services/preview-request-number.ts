import {
  previewNextNumber,
  type NumberingContext,
} from "@/features/numbering/api";
import { DomainError } from "@/shared/utils/error-handling";
import { requestNumbers } from "../request-numbers";

export async function previewRequestNumber(
  context: NumberingContext,
): Promise<string | null> {
  try {
    const { number } = await previewNextNumber(context, requestNumbers);
    return number;
  } catch (error) {
    if (
      error instanceof DomainError &&
      error.code === "numbering.numbers-used-up"
    ) {
      return null;
    }
    throw error;
  }
}
