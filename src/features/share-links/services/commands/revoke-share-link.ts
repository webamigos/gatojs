"use server";

import { can } from "@/shared/lib/auth/permissions";
import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { revokeShareLinkSchema } from "../../contracts/share-link.schemas";
import { findShareTarget } from "../../registry";

const revoke = defineCommand({
  key: "share-links.revoke",
  module: "share-links",
  access: "module",
  input: revokeShareLinkSchema,
  failureCode: "share-links.close-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["share-links.revoked"],
  run: async ({ id }, context, emit): Promise<OperationResult<void>> => {
    const { organizationId, userId } = context;
    const link = await prisma.shareLink.findFirst({
      where: { id, organizationId },
      select: { target: true, targetId: true },
    });
    if (link === null) {
      return failure("core.record-not-found");
    }
    const { target, targetId } = link;
    const { permission } = await findShareTarget(target);
    if (!can(context, permission)) {
      return failure("core.denied");
    }
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.shareLink.updateMany({
        where: { id, organizationId, revokedAt: null },
        data: { revokedAt: new Date(), revokedById: userId },
      });
      if (count > 0) {
        await emit(
          "share-links.revoked",
          { shareLinkId: id, target, targetId },
          { tx },
        );
      }
    });
    return { success: true };
  },
});

export async function revokeShareLink(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(revoke, input, confirmation);
}
