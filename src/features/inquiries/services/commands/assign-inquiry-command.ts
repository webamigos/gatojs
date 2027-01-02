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
  run: async (): Promise<never> => {
    throw new Error("not implemented");
  },
});

export async function assignInquiryCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(assignInquiry, input, confirmation);
}
