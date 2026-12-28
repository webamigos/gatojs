"use server";

import type { Prisma } from "@/generated/prisma/client";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { updateRequestSchema } from "../../contracts/request.schemas";

const STATUSES_WITH_OPEN_AMOUNT = ["draft", "submitted"];

function amountOpenOrSame(
  amount: number | undefined,
): Prisma.RequestWhereInput {
  return amount === undefined
    ? {}
    : { OR: [{ status: { in: STATUSES_WITH_OPEN_AMOUNT } }, { amount }] };
}

const updateRequest = defineCommand({
  key: "requests.update",
  module: "requests",
  access: "module",
  input: updateRequestSchema,
  failureCode: "requests.update-failed",
  invalidInputCode: () => "core.invalid-input",
  events: ["requests.updated"],
  run: (
    { id, title, amount, version },
    { organizationId },
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const loaded = { id, organizationId, ...unchangedSince(version) };
      const { count } = await tx.request.updateMany({
        where: { ...loaded, ...amountOpenOrSame(amount) },
        data: { title, amount },
      });
      if (count === 0) {
        if ((await tx.request.count({ where: loaded })) > 0) {
          return failure("requests.amount-locked");
        }
        return recordChangedOrNotFound(() =>
          tx.request.count({ where: { id, organizationId } }),
        );
      }
      await emit("requests.updated", { requestId: id }, { tx });
      return { success: true };
    }),
});

export async function updateRequestCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateRequest, input, confirmation);
}
