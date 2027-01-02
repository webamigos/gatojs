"use server";

import { anyArchiveState } from "@/shared/lib/archive/archive-state";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { erasePersonSchema } from "../../contracts/person.schemas";
import { companyScope } from "../company-scope";
import {
  ERASED_PERSON_FIELDS,
  nameToType,
  PERSON_FIELDS,
} from "../person-fields";
import { lockPerson } from "../person-lock";
import { personScope } from "../person-scope";

const erasePerson = defineCommand({
  key: "contacts.erase-person",
  module: "contacts",
  access: "module",
  permission: "contacts.erase",
  input: erasePersonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-erased"],
  blockedWhenImpersonating: true,
  run: ({ id, typedName }, context, emit): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId, userId } = context;
      await lockPerson(tx, context, id);
      const person = await tx.person.findFirst({
        where: personScope.where(context, {
          organizationId,
          id,
          archivedAt: anyArchiveState,
        }),
        select: {
          ...PERSON_FIELDS,
          archivedAt: true,
          archivedById: true,
          erasedAt: true,
        },
      });
      if (person === null) {
        return failure("contacts.person-not-found");
      }
      if (person.erasedAt !== null) {
        return failure("contacts.person-erased");
      }
      if (nameToType(person) !== typedName) {
        return failure("core.invalid-input");
      }
      const erasedAt = new Date();
      const isArchived = person.archivedAt !== null;
      await tx.person.updateMany({
        where: { id, organizationId, archivedAt: anyArchiveState },
        data: {
          ...ERASED_PERSON_FIELDS,
          erasedAt,
          archivedAt: person.archivedAt ?? erasedAt,
          archivedById: isArchived ? person.archivedById : userId,
        },
      });
      await tx.companyPerson.deleteMany({
        where: { organizationId, personId: id },
      });
      // WHY: a text about a person can hold anything about them, so no entry and no follow-up stays.
      await tx.contactEntry.deleteMany({
        where: { organizationId, personId: id },
      });
      await tx.followUp.deleteMany({
        where: { organizationId, personId: id },
      });
      await tx.company.updateMany({
        where: {
          organizationId,
          primaryPersonId: id,
          archivedAt: anyArchiveState,
          ...companyScope.every(
            "an erased person leaves every company, also one the eraser does not see",
          ),
        },
        data: { primaryPersonId: null },
      });
      await emit("contacts.person-erased", { personId: id }, { tx });
      return { success: true };
    }),
});

export async function erasePersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(erasePerson, input, confirmation);
}
