"use server";

import { applyTransition, auditTransition } from "@/features/workflows/api";
import type { StatusTransition } from "@/features/workflows/contracts/transition.schemas";
import { can } from "@/shared/lib/auth/permissions";
import { auditActor, trackAudit } from "@/shared/lib/audit";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { recordVersion } from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import {
  changeStatusSchema,
  type STATUS_CHANGES,
} from "../../contracts/change-status.schemas";
import { quoteWorkflow } from "../../quote-workflow";
import { findVersion } from "../find-version";
import { refusal } from "../quote-client";
import { assertCustomer } from "../quote-parties";
import { recountDraft, type Recounted } from "../recount-draft";

type StatusChange = (typeof STATUS_CHANGES)[number];

function isCountedAgain(transition: StatusChange): boolean {
  return transition === "confirm" || transition === "submit";
}

function refusalOfCounted(
  transition: StatusChange,
  { arePricesChanged, reasons }: Recounted,
): string | null {
  if (arePricesChanged) {
    return "quotes.prices-changed";
  }
  const isApprovalNeeded = reasons.length > 0;
  if (transition === "confirm" && isApprovalNeeded) {
    return "quotes.approval-needed";
  }
  return transition === "submit" && !isApprovalNeeded
    ? "quotes.approval-not-needed"
    : null;
}

const changeStatus = defineCommand({
  key: "quotes.change-status",
  module: "quotes",
  access: "module",
  input: changeStatusSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.status-changed"],
  run: async (
    { version, ...input },
    context,
    emit,
  ): Promise<OperationResult<StatusTransition>> => {
    const { transition, recordId, from } = input;
    const isCounted = isCountedAgain(transition);
    if (isCounted && !can(context, "quotes.edit")) {
      return failure("core.denied");
    }
    // WHY: new amounts and reasons stay saved when the status does not move, so the page shows them.
    const outcome = await prisma.$transaction(async (tx) => {
      const found = await findVersion(tx, context, recordId);
      const { quote, status, versionNumber, updatedAt } = found;
      if (status === from && recordVersion(updatedAt) !== version) {
        throw refusal("core.record-changed");
      }
      if (isCounted && status === "draft") {
        await assertCustomer(tx, context, quote);
        const counted = await recountDraft(tx, context, found);
        const code = refusalOfCounted(transition, counted);
        if (code !== null) {
          const { arePricesChanged, gross } = counted;
          return {
            code,
            repriced: arePricesChanged
              ? { quoteId: quote.id, before: found.gross, after: gross }
              : null,
          };
        }
      }
      const change = await applyTransition(tx, quoteWorkflow, context, input);
      await emit(
        "quotes.status-changed",
        {
          ...change,
          quoteId: quote.id,
          number: quote.number,
          versionNumber,
        },
        { tx },
      );
      return { change };
    });
    if (outcome.change === undefined) {
      const { repriced } = outcome;
      if (repriced !== null) {
        await trackAudit({
          ...auditActor(context),
          action: "quotes.draft-updated",
          entityType: "quotes.quote",
          entityId: repriced.quoteId,
          oldData: { gross: repriced.before },
          newData: { gross: repriced.after },
        });
      }
      return failure(outcome.code);
    }
    await auditTransition(quoteWorkflow, context, outcome.change);
    return { success: true, data: outcome.change };
  },
});

export async function changeStatusCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<StatusTransition>> {
  return runCommand(changeStatus, input, confirmation);
}
