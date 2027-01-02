import "server-only";

import { companyScope, personScope } from "@/features/contacts/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import { senderName } from "../../contracts/inquiry-sender";
import { resultSchema, statusSchema } from "../../contracts/inquiry-status";
import type { InquiryDetails } from "../../contracts/inquiry.types";
import { nameOfPerson } from "../person-name";

const SEES_CONTACT = "a person who sees an inquiry also sees who sent it";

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
      linkedPerson: {
        select: {
          ...personScope.every(SEES_CONTACT),
          id: true,
          firstName: true,
          lastName: true,
        },
      },
      linkedCompany: {
        select: {
          ...companyScope.every(SEES_CONTACT),
          id: true,
          name: true,
        },
      },
    },
  });
  if (row === null) {
    return null;
  }
  const {
    form,
    owner,
    status,
    result,
    linkedPerson,
    linkedCompany,
    ...inquiry
  } = row;
  return {
    ...inquiry,
    sender: senderName(row),
    formTitle: form.title,
    status: statusSchema.parse(status),
    result: resultSchema.nullable().parse(result),
    owner: owner && { value: owner.id, label: owner.name },
    contact: linkedPerson && {
      personId: linkedPerson.id,
      personName: nameOfPerson(linkedPerson) || null,
      company: linkedCompany,
    },
  };
}
