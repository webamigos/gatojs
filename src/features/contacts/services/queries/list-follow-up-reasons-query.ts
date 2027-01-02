import "server-only";

import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import type { FollowUpReasonRow } from "../../contracts/follow-up.types";

export async function listFollowUpReasonsQuery(): Promise<FollowUpReasonRow[]> {
  throw new Error("not implemented");
}
