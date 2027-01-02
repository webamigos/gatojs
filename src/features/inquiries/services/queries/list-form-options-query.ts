import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { prisma } from "@/shared/lib/prisma";

export async function listFormOptionsQuery(): Promise<SelectOption[]> {
  const { organizationId } = await requirePermission("inquiries.view");
  const forms = await prisma.inquiryForm.findMany({
    where: { organizationId },
    select: { id: true, title: true },
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  return forms.map(({ id, title }) => ({ value: id, label: title }));
}
