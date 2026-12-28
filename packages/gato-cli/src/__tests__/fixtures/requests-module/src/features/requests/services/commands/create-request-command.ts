"use server";

import {
  claimNumber,
  nextNumber,
  withUniqueNumber,
} from "@/features/numbering/api";
import { startWorkflow } from "@/features/workflows/api";
import { can } from "@/shared/lib/auth/permissions";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { createRequestSchema } from "../../contracts/request.schemas";
import type { CreatedRequest } from "../../contracts/request.types";
import { requestNumbers } from "../../request-numbers";
import { requestWorkflow } from "../../request-workflow";

const createRequest = defineCommand({
  key: "requests.create",
  module: "requests",
  access: "module",
  input: createRequestSchema,
  failureCode: "requests.create-failed",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.created"],
  run: async (
    { title, amount, number: manualNumber },
    context,
    emit,
  ): Promise<OperationResult<CreatedRequest>> => {
    if (manualNumber !== undefined && !can(context, "requests.set-number")) {
      return failure("core.denied");
    }
    const request = await withUniqueNumber(requestNumbers, () =>
      prisma.$transaction(async (tx) => {
        const { number } =
          manualNumber === undefined
            ? await nextNumber(tx, context, requestNumbers)
            : await claimNumber(tx, context, requestNumbers, manualNumber);
        const created = await tx.request.create({
          data: {
            organizationId: context.organizationId,
            createdById: context.userId,
            number,
            title,
            amount,
          },
          select: { id: true, number: true },
        });
        await startWorkflow(tx, requestWorkflow, context, created.id);
        await emit("requests.created", { requestId: created.id }, { tx });
        return created;
      }),
    );
    return { success: true, data: request };
  },
});

export async function createRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<CreatedRequest>> {
  return runCommand(createRequest, input, confirmation);
}
