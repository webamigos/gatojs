"use server";

import { failure } from "@/shared/lib/commands/command-errors";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import { lockForOrganization } from "@/shared/lib/tenant-scope";
import type { OperationResult } from "@/shared/types/common";
import { updateSettingsSchema } from "../../contracts/settings.schemas";
import { readSettings } from "../settings";

const updateSettings = defineCommand({
  key: "inquiries.update-settings",
  module: "inquiries",
  access: "module",
  permission: "inquiries.manage",
  input: updateSettingsSchema,
  failureCode: "inquiries.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["inquiries.settings-changed"],
  run: async (): Promise<never> => {
    throw new Error("not implemented");
  },
});

export async function updateSettingsCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<void>> {
  return runCommand(updateSettings, input, confirmation);
}
