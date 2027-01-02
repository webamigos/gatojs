import { emitEvent } from "@/shared/lib/events";
import { prisma } from "@/shared/lib/prisma";
import type { NewInquiry } from "../contracts/inquiry.types";
import type { OpenInquiryForm } from "./with-inquiry-form";

export async function saveInquiry(
  { organizationId, consentText }: OpenInquiryForm,
  inquiry: NewInquiry,
): Promise<void> {
  const origin = { organizationId, actorUserId: null, serviceMode: false };
  const { afterCommit } = await prisma.$transaction(async (tx) => {
    const { id } = await tx.inquiry.create({
      data: { ...inquiry, organizationId, consentText },
      select: { id: true },
    });
    return emitEvent(
      origin,
      "inquiries.received",
      { inquiryId: id, formId: inquiry.formId },
      { tx },
    );
  });
  await afterCommit();
}
