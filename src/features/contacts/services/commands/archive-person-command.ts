"use server";

import {
  archiveInputSchema,
  type ArchivedRecord,
} from "@/shared/lib/archive/archive.schemas";
import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { runArchive } from "@/shared/lib/archive/run-archive";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { personArchive } from "../../person-archive";
import { personScope } from "../person-scope";

const archivePerson = defineCommand({
  key: "contacts.archive-person",
  module: "contacts",
  access: "module",
  permission: "contacts.archive",
  input: archiveInputSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-archived"],
  run: async (input, context, emit) => {
    await personScope.assertVisible(prisma, context, input.recordId, {
      archivedAt: anyArchiveState,
    });
    return runArchive(personArchive, context, input, (tx, { recordId }) =>
      emit("contacts.person-archived", { recordId }, { tx }),
    );
  },
});

export async function archivePersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<ArchivedRecord>> {
  return runCommand(archivePerson, input, confirmation);
}
