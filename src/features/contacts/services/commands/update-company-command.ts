"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateCompanySchema } from "../../contracts/company.schemas";
import { COMPANY_FIELDS, changedCompanyFields } from "../company-changes";
import { assertOwnerIsMember } from "../company-owner";
import { companyScope } from "../company-scope";
import { emailDomainOf } from "../email-domain";
import { assertGroupExists } from "../references";
import { refuseBrokenConstraint } from "../refusal";

const updateCompany = defineCommand({
  key: "contacts.update-company",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: updateCompanySchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.company-updated"],
  run: (
    { id, version, ...fields },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId } = context;
      await companyScope.assertVisible(tx, context, id);
      const loaded = { id, organizationId, ...unchangedSince(version) };
      const saved = await tx.company.findFirst({
        where: loaded,
        select: COMPANY_FIELDS,
      });
      if (saved === null) {
        return recordChangedOrNotFound(() =>
          tx.company.count({ where: { id, organizationId } }),
        );
      }
      const changedFields = changedCompanyFields(saved, fields);
      if (changedFields.length === 0) {
        return { success: true };
      }
      if (changedFields.includes("ownerId")) {
        await assertOwnerIsMember(tx, organizationId, fields.ownerId);
      }
      if (changedFields.includes("groupId")) {
        await assertGroupExists(tx, context, fields.groupId);
      }
      const { email = saved.email, website = saved.website } = fields;
      const { count } = await refuseBrokenConstraint(
        "reference",
        "contacts.group-not-found",
        () =>
          tx.company.updateMany({
            where: loaded,
            data: { ...fields, emailDomain: emailDomainOf({ email, website }) },
          }),
      );
      if (count === 0) {
        return recordChangedOrNotFound(() =>
          tx.company.count({ where: { id, organizationId } }),
        );
      }
      await emit(
        "contacts.company-updated",
        { companyId: id, changedFields },
        { tx },
      );
      return { success: true };
    }),
});

export async function updateCompanyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateCompany, input, confirmation);
}
