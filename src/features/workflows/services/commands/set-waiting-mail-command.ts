"use server";

import { codedError } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { setWaitingMailSchema } from "../../contracts/waiting-mail.schemas";
import { switchWaitingMail } from "../mail-setting";

const setWaitingMail = defineCommand({
  key: "workflows.set-waiting-mail",
  module: "workflows",
  access: "module",
  input: setWaitingMailSchema,
  failureCode: "workflows.mail-setting-failed",
  events: ["workflows.waiting-mail-changed"],
  run: async ({ enabled }, context, emit): Promise<OperationResult> => {
    if (context.serviceMode) {
      throw codedError("workflows.mail-setting-members-only");
    }
    await prisma.$transaction(async (tx) => {
      const { changed } = await switchWaitingMail(tx, context, enabled);
      if (changed) {
        await emit("workflows.waiting-mail-changed", { enabled }, { tx });
      }
    });
    return { success: true };
  },
});

export async function setWaitingMailCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(setWaitingMail, input, confirmation);
}
