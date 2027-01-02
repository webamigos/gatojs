import { startWorkflow } from "@/features/workflows/api";
import type { OrgContext } from "@/shared/lib/auth/org-context";
import { quoteWorkflow } from "../quote-workflow";
import type { DraftContent } from "./draft-content";
import type { QuoteClient } from "./quote-client";
import { quoteScope } from "./quote-scope";

interface NewVersion {
  quote: { id: string; number: string };
  versionNumber: number;
  content: DraftContent;
}

export async function insertVersion(
  tx: QuoteClient,
  context: OrgContext,
  { quote, versionNumber, content }: NewVersion,
): Promise<string> {
  throw new Error("not implemented");
}
