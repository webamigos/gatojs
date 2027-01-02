"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { assignInquirySchema } from "../../contracts/inquiry.schemas";
import { areMembers } from "../members";

const assignInquiry = defineCommand({
  key: "inquiries.assign",
  module: "inquiries",
  access: "module",
  permission: "inquiries.edit",
  input: assignInquirySchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.assigned"],
  run: (
    { id, ownerId },
    { organizationId },
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      if (
        ownerId !== null &&
        !(await areMembers(tx, organizationId, [ownerId]))
      ) {
        return failure("inquiries.owner-not-member");
      }
      const { count } = await tx.inquiry.updateMany({
        where: { id, organizationId },
        data: { ownerId },
      });
      if (count === 0) {
        return failure("inquiries.not-found");
      }
      await emit("inquiries.assigned", { inquiryId: id, ownerId }, { tx });
      return { success: true };
    }),
});

export async function assignInquiryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(assignInquiry, input, confirmation);
}
