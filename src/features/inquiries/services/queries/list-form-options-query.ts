import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import type { SelectOption } from "@/shared/lib/options/select-option";
import { prisma } from "@/shared/lib/prisma";

export async function listFormOptionsQuery(): Promise<SelectOption[]> {
  throw new Error("not implemented");
}
