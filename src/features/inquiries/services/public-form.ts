import { cache } from "react";
import { prisma } from "@/shared/lib/prisma";
import type { PublicForm } from "../contracts/form.types";
import { withInquiryForm, type OpenInquiryForm } from "./with-inquiry-form";

async function toPublicForm({
  id: _id,
  organizationId,
  ...form
}: OpenInquiryForm): Promise<PublicForm> {
  const { name } = await prisma.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true },
  });
  return { ...form, organizationName: name, openedAt: Date.now() };
}

export const publicFormAt = cache(
  async (address: string): Promise<PublicForm | null> => {
    const answer = await withInquiryForm(address, toPublicForm);
    return answer.status === "open" ? answer.value : null;
  },
);
