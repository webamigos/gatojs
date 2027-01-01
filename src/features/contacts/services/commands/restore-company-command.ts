"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { companyArchive } from "../../company-archive";
import { companyScope } from "../company-scope";

const restoreCompany = defineCommand({
  key: "contacts.restore-company",
  module: "contacts",
  access: "module",
  permission: "contacts.archive",
  input: archiveInputSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.company-restored"],
  run: async (input, context, emit) => {
    await companyScope.assertVisible(prisma, context, input.recordId, {
      archivedAt: anyArchiveState,
    });
    return runRestore(
      companyArchive,
      context,
      input,
      async (tx, { recordId }) => {
        await tx.company.updateMany({
          where: { id: recordId, organizationId: context.organizationId },
          data: { duplicateOfId: null },
        });
        await emit("contacts.company-restored", { recordId }, { tx });
      },
    );
  },
});

export async function restoreCompanyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restoreCompany, input, confirmation);
}
