import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { QuoteSettingsView } from "../../contracts/quote.types";
import { readSettings } from "../settings";

export async function getSettingsQuery(): Promise<QuoteSettingsView> {
  const context = await requirePermission("quotes.manage");
  return readSettings(prisma, context);
}
