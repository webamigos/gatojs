import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { loadPage } from "@/shared/lib/list/load-page";
import { containsText } from "@/shared/lib/list/search-text";
import { prisma } from "@/shared/lib/prisma";
import type { PaginatedResult } from "@/shared/types/common";
import {
  readInquiryListFilters,
  type InquiryListFilters,
} from "../../contracts/inquiry-list.schemas";
import { senderName } from "../../contracts/inquiry-sender";
import { OPEN_STATUSES, statusSchema } from "../../contracts/inquiry-status";
import type { InquiryRow } from "../../contracts/inquiry.types";

const ROW = {
  id: true,
  name: true,
  email: true,
  company: true,
  status: true,
  createdAt: true,
  form: { select: { title: true } },
  owner: { select: { name: true } },
} as const satisfies Prisma.InquirySelect;

function statusWhere(
  status: InquiryListFilters["status"],
): Prisma.InquiryWhereInput {
  if (status === undefined) {
    return { status: { in: [...OPEN_STATUSES] } };
  }
  return { status: status === "all" ? { not: "spam" } : status };
}

function searchWhere(search: string | undefined): Prisma.InquiryWhereInput {
  if (search === undefined) {
    return {};
  }
  const text = containsText(search);
  return { OR: [{ name: text }, { email: text }, { company: text }] };
}

function toRow({
  id,
  company,
  status,
  createdAt,
  form,
  owner,
  ...sender
}: Prisma.InquiryGetPayload<{ select: typeof ROW }>): InquiryRow {
  return {
    id,
    sender: senderName(sender),
    company,
    formTitle: form.title,
    status: statusSchema.parse(status),
    ownerName: owner?.name ?? null,
    createdAt,
  };
}

export async function listInquiriesQuery(
  input: unknown,
): Promise<PaginatedResult<InquiryRow>> {
  const { organizationId } = await requirePermission("inquiries.view");
  const { page, pageSize, search, status, ownerId, formId, sortDir } =
    readInquiryListFilters(input);
  const where = {
    ...searchWhere(search),
    ...statusWhere(status),
    ...(ownerId === undefined ? {} : { ownerId }),
    ...(formId === undefined ? {} : { formId }),
    organizationId,
  } satisfies Prisma.InquiryWhereInput;
  const result = await loadPage({
    page,
    pageSize,
    groups: [
      {
        count: () => prisma.inquiry.count({ where }),
        find: (window) =>
          prisma.inquiry.findMany({
            ...window,
            where,
            orderBy: [{ createdAt: sortDir }, { id: sortDir }],
            select: ROW,
          }),
      },
    ],
  });
  return { ...result, items: result.items.map(toRow) };
}
