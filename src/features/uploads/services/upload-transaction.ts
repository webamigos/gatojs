import { currentImport } from "@/shared/lib/import/import-scope";
import { prisma } from "@/shared/lib/prisma";
import type { UploadTransaction } from "../contracts/server-upload.types";

class DryRunEnd extends Error {
  name = "DryRunEnd";

  constructor(readonly result: unknown) {
    super("the dry run is rolled back");
  }
}

export function isDryRun(): boolean {
  return currentImport()?.dryRun === true;
}

export async function inUploadTransaction<T>(
  callerTx: UploadTransaction | undefined,
  work: (tx: UploadTransaction) => Promise<T>,
  options?: { timeout: number },
): Promise<T> {
  if (callerTx !== undefined) {
    return work(callerTx);
  }
  if (!isDryRun()) {
    return prisma.$transaction(work, options);
  }
  try {
    return await prisma.$transaction(async (tx) => {
      throw new DryRunEnd(await work(tx));
    }, options);
  } catch (error) {
    if (error instanceof DryRunEnd) {
      return error.result as T;
    }
    throw error;
  }
}

export function once(run: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined;
  return () => (running ??= run());
}
