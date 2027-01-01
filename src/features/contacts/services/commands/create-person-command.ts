"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createPersonSchema } from "../../contracts/person.schemas";
import { personFieldsOf } from "../person-fields";
import { requireCompany } from "../references";

const createPerson = defineCommand({
  key: "contacts.create-person",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: createPersonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-created", "contacts.person-linked"],
  run: (
    { company, ...fields },
    context,
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      const { id } = await tx.person.create({
        data: { ...personFieldsOf(fields), organizationId },
        select: { id: true },
      });
      await emit("contacts.person-created", { personId: id }, { tx });
      if (company !== undefined) {
        const { id: companyId } = await requireCompany(tx, context, company.id);
        await tx.companyPerson.create({
          data: {
            organizationId,
            companyId,
            personId: id,
            jobTitle: company.jobTitle,
          },
        });
        await emit(
          "contacts.person-linked",
          { companyId, personId: id },
          { tx },
        );
      }
      return { success: true, data: { id } };
    }),
});

export async function createPersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createPerson, input, confirmation);
}
