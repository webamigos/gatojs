import { subDays, subMonths } from "date-fns";
import { deleteStatusHistory } from "@/features/workflows/api";
import type { Prisma } from "@/generated/prisma/client";
import { errorNameOf } from "@/shared/lib/error-name";
import { JobFailure, type OrganizationJobContext } from "@/shared/lib/jobs";
import { prisma } from "@/shared/lib/prisma";
import { inquiryWorkflow } from "../inquiry-workflow";
import { readSettings } from "./settings";

const PAGE_SIZE = 100;
const SPAM_DAYS = 30;

// WHY: the next page starts after the last id, so an inquiry that failed is not read again.

export async function pruneInquiries(
  _payload: Record<string, never>,
  job: OrganizationJobContext,
): Promise<{ deleted: number }> {
  throw new Error("not implemented");
}
