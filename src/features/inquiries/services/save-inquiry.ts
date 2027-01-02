import { emitEvent } from "@/shared/lib/events";
import { prisma } from "@/shared/lib/prisma";
import type { NewInquiry } from "../contracts/inquiry.types";
import type { OpenInquiryForm } from "./with-inquiry-form";

export async function saveInquiry(
  { organizationId, consentText }: OpenInquiryForm,
  inquiry: NewInquiry,
): Promise<void> {
  throw new Error("not implemented");
}
