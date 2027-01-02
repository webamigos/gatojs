"use server";

import { addCompany, addPerson } from "@/features/contacts/api";
import { can } from "@/shared/lib/auth/permissions";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createContactSchema } from "../../contracts/inquiry.schemas";
import { lockUnlinkedInquiry, saveContact } from "../link-contact";
import { areMembers } from "../members";

const createContact = defineCommand({
  key: "inquiries.create-contact",
  module: "inquiries",
  access: "module",
  permission: "inquiries.edit",
  input: createContactSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: [
    "contacts.company-created",
    "contacts.person-created",
    "contacts.person-linked",
    "inquiries.contact-linked",
  ],
  run: async (
    { id, company, ...person },
    context,
    emit,
  ): Promise<OperationResult<void>> => {
    if (!can(context, "contacts.edit")) {
      return failure("core.denied");
    }
    const { organizationId, userId } = context;
    await prisma.$transaction(async (tx) => {
      await lockUnlinkedInquiry(tx, context, id);
      let companyId: string | null = null;
      if (company.kind === "existing") {
        companyId = company.id;
      }
      if (company.kind === "new") {
        // WHY: somebody who sees only their own companies would lose this one right after adding it.
        const isMember = await areMembers(tx, organizationId, [userId]);
        const added = await addCompany(tx, context, emit, {
          name: company.name,
          ownerId: isMember ? userId : null,
        });
        companyId = added.id;
      }
      const { id: personId } = await addPerson(tx, context, emit, {
        ...person,
        ...(companyId !== null && {
          company: { id: companyId, jobTitle: null },
        }),
      });
      await saveContact(tx, context, emit, { id, personId, companyId });
    });
    return { success: true };
  },
});

export async function createContactCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(createContact, input, confirmation);
}
