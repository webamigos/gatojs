"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import type {
  DataScopeClient,
  PersonContext,
} from "@/shared/lib/auth/data-scope";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { runRestore } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { personArchive } from "../../person-archive";
import { personScope } from "../person-scope";
import { refusal } from "../refusal";

async function assertNotErased(
  db: DataScopeClient,
  context: PersonContext,
  recordId: string,
): Promise<void> {
  const erased = await db.person.count({
    where: personScope.where(context, {
      id: recordId,
      organizationId: context.organizationId,
      erasedAt: { not: null },
      archivedAt: anyArchiveState,
    }),
  });
  if (erased > 0) {
    throw refusal("contacts.person-erased");
  }
}

const restorePerson = defineCommand({
  key: "contacts.restore-person",
  module: "contacts",
  access: "module",
  permission: "contacts.archive",
  input: archiveInputSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-restored"],
  run: async (input, context, emit) => {
    const { recordId } = input;
    await personScope.assertVisible(prisma, context, recordId, {
      archivedAt: anyArchiveState,
    });
    try {
      return await runRestore(personArchive, context, input, async (tx) => {
        await assertNotErased(tx, context, recordId);
        await emit("contacts.person-restored", { recordId }, { tx });
      });
    } catch (error) {
      // WHY: data removed in the meantime moves the day of the archive, so the restore itself
      // would answer that the record is not archived.
      await assertNotErased(prisma, context, recordId);
      throw error;
    }
  },
});

export async function restorePersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restorePerson, input, confirmation);
}
