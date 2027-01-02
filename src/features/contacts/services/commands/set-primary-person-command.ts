"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { setPrimaryPersonSchema } from "../../contracts/person.schemas";
import { lockPeopleOfCompany } from "../person-lock";
import { savePrimaryPerson } from "../primary-person";
import { requireCompany, requirePerson } from "../references";

const setPrimaryPerson = defineCommand({
  key: "contacts.set-primary-person",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: setPrimaryPersonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.company-updated"],
  run: (
    { companyId, personId },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      await lockPeopleOfCompany(tx, context, companyId);
      await requireCompany(tx, context, companyId);
      if (personId !== null) {
        const links = await tx.companyPerson.count({
          where: { organizationId, companyId, personId },
        });
        if (links === 0) {
          return failure("contacts.person-not-linked");
        }
        await requirePerson(tx, context, personId);
      }
      await savePrimaryPerson(tx, context, { companyId, personId });
      await emit(
        "contacts.company-updated",
        { companyId, changedFields: ["primaryPersonId"] },
        { tx },
      );
      return { success: true };
    }),
});

export async function setPrimaryPersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(setPrimaryPerson, input, confirmation);
}
