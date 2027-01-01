"use server";

import type { ArchivedRecord } from "@/shared/lib/archive/archive.schemas";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { companyArchive } from "../../company-archive";
import { archiveCompanySchema } from "../../contracts/company.schemas";
import { companyScope } from "../company-scope";
import { markDuplicate } from "../mark-duplicate";

const archiveCompany = defineCommand({
  key: "contacts.archive-company",
  module: "contacts",
  access: "module",
  permission: "contacts.archive",
  input: archiveCompanySchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.company-archived"],
  run: async ({ duplicateOfId, ...input }, context, emit) => {
    await companyScope.assertVisible(prisma, context, input.recordId, {
      archivedAt: anyArchiveState,
    });
    return runArchive(
      companyArchive,
      context,
      input,
      async (tx, { recordId }) => {
        if (duplicateOfId !== undefined) {
          await markDuplicate(tx, context, { recordId, duplicateOfId });
        }
        await emit("contacts.company-archived", { recordId }, { tx });
      },
    );
  },
});

export async function archiveCompanyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archiveCompany, input, confirmation);
}
