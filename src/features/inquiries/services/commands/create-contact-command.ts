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
  run: async (): Promise<never> => {
    throw new Error("not implemented");
  },
});

export async function createContactCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(createContact, input, confirmation);
}
