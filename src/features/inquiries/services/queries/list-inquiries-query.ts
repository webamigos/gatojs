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

export async function listInquiriesQuery(
  input: unknown,
): Promise<PaginatedResult<InquiryRow>> {
  throw new Error("not implemented");
}
