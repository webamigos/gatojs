import "server-only";

import { marginFacts, type MarginFacts } from "@/features/catalog/api";
import { requirePermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { quoteScope } from "../quote-scope";
import { shownVersionId } from "../shown-version";

export async function getMarginsQuery(
  quoteId: string,
  versionNumber?: number,
): Promise<ReadonlyMap<string, MarginFacts | null>> {
  throw new Error("not implemented");
}
