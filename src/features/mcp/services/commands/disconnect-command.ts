"use server";

import { codedError } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import type { OperationResult } from "@/shared/types/common";
import { disconnectSchema } from "../../contracts/disconnect.schemas";
import { clientNameOf } from "../client-name";
import { deleteGrants } from "../delete-grants";

const disconnect = defineCommand({
  key: "mcp.disconnect",
  blockedWhenImpersonating: true,
  module: "mcp",
  access: "member",
  input: disconnectSchema,
  failureCode: "mcp.disconnect-failed",
  events: ["mcp.disconnected"],
  run: async (
    { clientId },
    { userId, organizationId },
    emit,
  ): Promise<OperationResult> => {
    const clientName = await clientNameOf(clientId);
    const deleted = await deleteGrants({ userId, clientId, organizationId });
    if (deleted.length === 0) {
      throw codedError("mcp.not-connected");
    }
    emit("mcp.disconnected", {
      userId,
      clientId,
      clientName,
      reason: "user",
    });
    return { success: true };
  },
});

export async function disconnectCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult> {
  return runCommand(disconnect, input, confirmation);
}
