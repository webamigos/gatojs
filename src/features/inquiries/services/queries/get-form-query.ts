import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { idSchema } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { InquiryFormDetails } from "../../contracts/form.types";
import { FORM_FIELDS, toFormFields } from "../form-fields";
import { formUrl } from "../form-url";

export async function getFormQuery(
  id: string,
): Promise<InquiryFormDetails | null> {
  const { organizationId } = await requirePermission("inquiries.manage");
  if (!idSchema.safeParse(id).success) {
    return null;
  }
  const row = await prisma.inquiryForm.findFirst({
    where: { id, organizationId },
    select: {
      ...FORM_FIELDS,
      id: true,
      key: true,
      closedAt: true,
      updatedAt: true,
      isConfirmationOn: true,
      notifiedUserIds: true,
    },
  });
  if (row === null) {
    return null;
  }
  // WHY: who left the organization gets no mails, and their id would stop the next save.
  const members = await prisma.member.findMany({
    where: { organizationId, userId: { in: row.notifiedUserIds } },
    select: { userId: true },
  });
  return {
    ...toFormFields(row),
    isConfirmationOn: row.isConfirmationOn,
    notifiedUserIds: members.map(({ userId }) => userId),
    id: row.id,
    url: formUrl({ organizationId, key: row.key }),
    isOpen: row.closedAt === null,
    version: recordVersion(row.updatedAt),
  };
}
