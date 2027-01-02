"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { unlinkPersonSchema } from "../../contracts/person.schemas";
import { companyScope } from "../company-scope";
import { lockPeopleOfCompany } from "../person-lock";
import { savePrimaryPerson } from "../primary-person";
import { requireCompany } from "../references";

const unlinkPerson = defineCommand({
  key: "contacts.unlink-person",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: unlinkPersonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-unlinked"],
  run: (
    { companyId, personId },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      await lockPeopleOfCompany(tx, context, companyId);
      await requireCompany(tx, context, companyId);
      const { count } = await tx.companyPerson.deleteMany({
        where: { organizationId, companyId, personId },
      });
      if (count === 0) {
        return failure("contacts.person-not-linked");
      }
      const primary = await tx.company.count({
        where: companyScope.where(context, {
          id: companyId,
          organizationId,
          primaryPersonId: personId,
        }),
      });
      if (primary > 0) {
        await savePrimaryPerson(tx, context, { companyId, personId: null });
      }
      await emit("contacts.person-unlinked", { companyId, personId }, { tx });
      return { success: true };
    }),
});

export async function unlinkPersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(unlinkPerson, input, confirmation);
}
