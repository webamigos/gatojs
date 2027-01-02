import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { isId } from "@/shared/lib/ids";
import { prisma } from "@/shared/lib/prisma";
import type { QuoteContext } from "./quote-client";
import { quoteScope } from "./quote-scope";

const NO_SUCH_NUMBER = 0;

export async function shownVersionId(
  context: QuoteContext,
  quoteId: string,
  versionNumber: number | undefined,
): Promise<string | null> {
  throw new Error("not implemented");
}
