import { setTimeout as pause } from "node:timers/promises";
import { prisma } from "@/shared/lib/prisma";

const OVERLAP_MS = 50;

export async function countMembers(organizationId: string): Promise<string> {
  await pause(OVERLAP_MS);
  try {
    return String(await prisma.member.count({ where: { organizationId } }));
  } catch (error) {
    // WHY: the build can hold several copies of the error class, so instanceof is not reliable here.
    if (error instanceof Error && error.name === "TenantScopeError") {
      return "refused";
    }
    throw error;
  }
}
