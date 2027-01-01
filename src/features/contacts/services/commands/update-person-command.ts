"use server";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updatePersonSchema } from "../../contracts/person.schemas";
import {
  changedPersonFields,
  PERSON_FIELDS,
  personFieldsOf,
} from "../person-fields";
import { lockPerson } from "../person-lock";
import { personScope } from "../person-scope";

const updatePerson = defineCommand({
  key: "contacts.update-person",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: updatePersonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-updated"],
  run: (
    { id, version, ...typed },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      await lockPerson(tx, context, id);
      await personScope.assertVisible(tx, context, id, {
        archivedAt: anyArchiveState,
      });
      const erased = await tx.person.count({
        where: {
          id,
          organizationId,
          archivedAt: anyArchiveState,
          erasedAt: { not: null },
        },
      });
      if (erased > 0) {
        return failure("contacts.person-erased");
      }
      const active = { id, organizationId, archivedAt: null };
      const loaded = { ...active, ...unchangedSince(version) };
      const saved = await tx.person.findFirst({
        where: loaded,
        select: PERSON_FIELDS,
      });
      if (saved === null) {
        return recordChangedOrNotFound(() =>
          tx.person.count({ where: active }),
        );
      }
      const fields = personFieldsOf(typed);
      const changedFields = changedPersonFields(saved, fields);
      if (changedFields.length === 0) {
        return { success: true };
      }
      const { count } = await tx.person.updateMany({
        where: loaded,
        data: fields,
      });
      if (count === 0) {
        return recordChangedOrNotFound(() =>
          tx.person.count({ where: active }),
        );
      }
      await emit(
        "contacts.person-updated",
        { personId: id, changedFields },
        { tx },
      );
      return { success: true };
    }),
});

export async function updatePersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updatePerson, input, confirmation);
}
