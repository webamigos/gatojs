import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { senderName } from "../../contracts/inquiry-sender";
import { resultSchema, statusSchema } from "../../contracts/inquiry-status";
import type { InquiryDetails } from "../../contracts/inquiry.types";

export async function getInquiryQuery(
  id: string,
): Promise<InquiryDetails | null> {
  const { organizationId } = await requirePermission("inquiries.view");
  if (!isId(id)) {
    return null;
  }
  const row = await prisma.inquiry.findFirst({
    where: { id, organizationId },
    select: {
      id: true,
      email: true,
      name: true,
      phone: true,
      company: true,
      message: true,
      consentText: true,
      status: true,
      result: true,
      note: true,
      createdAt: true,
      form: { select: { title: true } },
      owner: { select: { id: true, name: true } },
    },
  });
  if (row === null) {
    return null;
  }
  const { form, owner, status, result, ...inquiry } = row;
  return {
    ...inquiry,
    sender: senderName(row),
    formTitle: form.title,
    status: statusSchema.parse(status),
    result: resultSchema.nullable().parse(result),
    owner: owner && { value: owner.id, label: owner.name },
  };
}
