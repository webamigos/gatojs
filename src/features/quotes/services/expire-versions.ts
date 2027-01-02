import { applyTransition, auditTransition } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import { errorNameOf } from "@/shared/lib/error-name";
import { emitEvent } from "@/shared/lib/events/emit-event";
import { JobFailure, type OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { calendarDayInTimeZone, dayToDateColumn } from "@/shared/lib/timezone";
import { quoteWorkflow } from "../quote-workflow";
import { lockQuote } from "./quote-client";

const PAGE_SIZE = 100;

interface OverdueVersion {
  id: string;
  quoteId: string;
}



// WHY: the next page starts after the last id, so a version that failed is not read again.




export async function expireVersions(
  _payload: Record<string, never>,
  ctx: OrganizationJobContext,
): Promise<{ expired: number }> {
  throw new Error("not implemented");
}
