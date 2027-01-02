"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { dayToDateColumn } from "@/shared/lib/timezone";
import type { OperationResult } from "@/shared/types/common";
import { updateFollowUpSchema } from "../../contracts/follow-up.schemas";
import { findFollowUpToChange } from "../find-follow-up";
import {
  assertAssigneeIsMember,
  assertDueOn,
  assertReasonExists,
} from "../follow-up-rules";

const CHANGEABLE = ["dueOn", "reasonId", "note", "assigneeId"] as const;

const updateFollowUp = defineCommand({
  key: "contacts.update-follow-up",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: updateFollowUpSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["contacts.follow-up-updated"],
  run: (
    { id, version, ...typed },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const saved = await findFollowUpToChange(tx, context, { id, version });
      const changedFields = CHANGEABLE.filter(
        (field) => saved[field] !== typed[field],
      );
      if (changedFields.length === 0) {
        return { success: true };
      }
      const { dueOn, reasonId, note, assigneeId } = typed;
      if (dueOn !== saved.dueOn) {
        assertDueOn(context, dueOn);
      }
      if (reasonId !== saved.reasonId) {
        await assertReasonExists(tx, context, reasonId);
      }
      if (assigneeId !== saved.assigneeId) {
        await assertAssigneeIsMember(tx, context, assigneeId);
      }
      const own = { id, organizationId: context.organizationId };
      const { count } = await tx.followUp.updateMany({
        where: { ...own, ...unchangedSince(version) },
        data: { dueOn: dayToDateColumn(dueOn), reasonId, note, assigneeId },
      });
      if (count === 0) {
        return recordChangedOrNotFound(() => tx.followUp.count({ where: own }));
      }
      const { companyId, personId } = saved;
      await emit(
        "contacts.follow-up-updated",
        { followUpId: id, companyId, personId, changedFields },
        { tx },
      );
      return { success: true };
    }),
});

export async function updateFollowUpCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateFollowUp, input, confirmation);
}
