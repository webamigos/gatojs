"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import {
  recordChangedOrNotFound,
  unchangedSince,
} from "@/shared/lib/commands/record-version";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { closeFollowUpSchema } from "../../contracts/close-follow-up.schemas";
import { isMember } from "../company-owner";
import { findFollowUpToChange } from "../find-follow-up";
import { planFollowUp } from "../plan-follow-up";
import { writeEntry } from "../write-entry";

const closeFollowUp = defineCommand({
  key: "contacts.close-follow-up",
  module: "contacts",
  access: "module",
  permission: "contacts.edit",
  input: closeFollowUpSchema,
  failureCode: "contacts.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: [
    "contacts.follow-up-closed",
    "contacts.entry-added",
    "contacts.follow-up-added",
  ],
  run: (
    { id, version, outcome, entry, next },
    context,
    emit,
  ): Promise<OperationResult<void>> =>
    prisma.$transaction(async (tx) => {
      const { organizationId, userId } = context;
      const { companyId, personId, reasonId, assigneeId } =
        await findFollowUpToChange(tx, context, { id, version });
      const parties = { companyId, personId };
      const own = { id, organizationId };
      const closedAt = new Date();
      const { count } = await tx.followUp.updateMany({
        where: { ...own, ...unchangedSince(version) },
        data: { closedAt, closedById: userId, outcome },
      });
      if (count === 0) {
        return recordChangedOrNotFound(() => tx.followUp.count({ where: own }));
      }
      await emit(
        "contacts.follow-up-closed",
        { followUpId: id, ...parties, outcome },
        { tx },
      );
      if (entry !== undefined) {
        const { id: entryId } = await writeEntry(tx, context, {
          ...entry,
          ...parties,
          occurredAt: closedAt,
        });
        await emit(
          "contacts.entry-added",
          { entryId, ...parties, kind: entry.kind },
          { tx },
        );
      }
      if (next !== undefined) {
        // WHY: a person who left the organization cannot come back to the customer again.
        const isStillThere =
          assigneeId === null ||
          (await isMember(tx, organizationId, assigneeId));
        const added = await planFollowUp(
          tx,
          context,
          {
            ...next,
            reasonId,
            assigneeId: isStillThere ? assigneeId : undefined,
          },
          parties,
        );
        await emit("contacts.follow-up-added", added, { tx });
      }
      return { success: true };
    }),
});

export async function closeFollowUpCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(closeFollowUp, input, confirmation);
}
