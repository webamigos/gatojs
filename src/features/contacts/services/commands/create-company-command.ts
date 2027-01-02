"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createCompanySchema } from "../../contracts/company.schemas";
import { assertOwnerIsMember } from "../company-owner";
import { emailDomainOf } from "../email-domain";
import { assertGroupExists } from "../references";
import { refuseBrokenConstraint } from "../refusal";

const createCompany = defineCommand({
  key: "contacts.create-company",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: createCompanySchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.company-created"],
  run: (
    fields,
    { organizationId },
    emit,
  ): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => {
      await assertOwnerIsMember(tx, organizationId, fields.ownerId);
      await assertGroupExists(tx, { organizationId }, fields.groupId);
      const { email = null, website = null } = fields;
      const { id } = await refuseBrokenConstraint(
        "reference",
        "contacts.group-not-found",
        () =>
          tx.company.create({
            data: {
              ...fields,
              organizationId,
              emailDomain: emailDomainOf({ email, website }),
            },
            select: { id: true },
          }),
      );
      await emit("contacts.company-created", { companyId: id }, { tx });
      return { success: true, data: { id } };
    }),
});

export async function createCompanyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createCompany, input, confirmation);
}
