import { deleteInBatches } from "@/shared/lib/delete-in-batches";
import { prisma } from "@/shared/lib/prisma";
import { runForOrganization } from "@/shared/lib/tenant-scope";

const ROWS_PER_DELETE = 5000;

export async function deleteOrganizationCalls(
  organizationId: string,
): Promise<void> {
  await runForOrganization(
    organizationId,
    "call log: rows of an organization that is being deleted",
    () =>
      deleteInBatches(
        (limit) =>
          prisma.apiCallLog.deleteMany({ where: { organizationId }, limit }),
        { batchSize: ROWS_PER_DELETE, shouldContinue: () => true },
      ),
  );
}
