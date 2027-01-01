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
import { personArchive } from "../../person-archive";
import { personScope } from "../person-scope";
import { refusal } from "../refusal";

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
    await personScope.assertVisible(prisma, context, input.recordId, {
      archivedAt: anyArchiveState,
    });
    return runRestore(
      personArchive,
      context,
      input,
      async (tx, { recordId }) => {
        const erased = await tx.person.count({
          where: {
            id: recordId,
            organizationId: context.organizationId,
            erasedAt: { not: null },
          },
        });
        if (erased > 0) {
          throw refusal("contacts.person-erased");
        }
        await emit("contacts.person-restored", { recordId }, { tx });
      },
    );
  },
});

export async function restorePersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(restorePerson, input, confirmation);
}
