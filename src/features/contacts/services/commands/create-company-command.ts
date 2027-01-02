"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createCompanySchema } from "../../contracts/company.schemas";
import { addCompany } from "../add-contact";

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
  run: (fields, context, emit): Promise<OperationResult<{ id: string }>> =>
    prisma.$transaction(async (tx) => ({
      success: true,
      data: await addCompany(tx, context, emit, fields),
    })),
});

export async function createCompanyCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ id: string }>> {
  return runCommand(createCompany, input, confirmation);
}
