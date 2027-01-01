"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { linkPersonSchema } from "../../contracts/person.schemas";
import { lockPeopleOfCompany } from "../person-lock";
import { requireCompany, requirePerson } from "../references";

const linkPerson = defineCommand({
  key: "contacts.link-person",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: linkPersonSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.person-linked"],
  run: (
    { companyId, personId, jobTitle },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      await lockPeopleOfCompany(tx, context, companyId);
      await requireCompany(tx, context, companyId);
      await requirePerson(tx, context, personId);
      const { count } = await tx.companyPerson.updateMany({
        where: { organizationId, companyId, personId },
        data: { jobTitle },
      });
      if (count === 0) {
        await tx.companyPerson.create({
          data: { organizationId, companyId, personId, jobTitle },
        });
      }
      await emit("contacts.person-linked", { companyId, personId }, { tx });
      return { success: true };
    }),
});

export async function linkPersonCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(linkPerson, input, confirmation);
}
