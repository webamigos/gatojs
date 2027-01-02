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
  throw new Error("not implemented");
}
