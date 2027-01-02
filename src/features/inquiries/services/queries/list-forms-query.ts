import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { InquiryFormRow } from "../../contracts/form.types";
import { formUrl } from "../form-url";

export async function listFormsQuery(): Promise<InquiryFormRow[]> {
  const { organizationId } = await requirePermission("inquiries.manage");
  const forms = await prisma.inquiryForm.findMany({
    where: { organizationId },
    select: { id: true, title: true, key: true, closedAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  return forms.map(({ id, title, key, closedAt }) => ({
    id,
    title,
    url: formUrl({ organizationId, key }),
    isOpen: closedAt === null,
  }));
}
