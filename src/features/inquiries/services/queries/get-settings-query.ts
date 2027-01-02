import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { InquirySettingsView } from "../../contracts/inquiry.types";
import { readSettings } from "../settings";

export async function getSettingsQuery(): Promise<InquirySettingsView> {
  const context = await requirePermission("inquiries.manage");
  return readSettings(prisma, context);
}
