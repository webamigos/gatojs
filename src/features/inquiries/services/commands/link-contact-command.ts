"use server";

import { can } from "@/shared/lib/auth/permissions";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { linkContactSchema } from "../../contracts/inquiry.schemas";
import {
  lockUnlinkedInquiry,
  requireContact,
  saveContact,
} from "../link-contact";

const linkContact = defineCommand({
  key: "inquiries.link-contact",
  module: "inquiries",
  access: "module",
  permission: "inquiries.edit",
  input: linkContactSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.contact-linked"],
  run: async (link, context, emit): Promise<OperationResult<void>> => {
    if (!can(context, "contacts.edit")) {
      return failure("core.denied");
    }
    await prisma.$transaction(async (tx) => {
      await lockUnlinkedInquiry(tx, context, link.id);
      await requireContact(tx, context, link);
      await saveContact(tx, context, emit, link);
    });
    return { success: true };
  },
});

export async function linkContactCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(linkContact, input, confirmation);
}
