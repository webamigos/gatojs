"use server";

import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import type { OperationResult } from "@/shared/types/common";
import { newVersionRefusal } from "../../contracts/new-version";
import { createVersionSchema } from "../../contracts/new-version.schemas";
import { copiedContent } from "../copied-content";
import { findVersion } from "../find-version";
import { insertVersion } from "../insert-version";
import { refusal } from "../quote-client";
import { personStillThere } from "../quote-parties";
import { quoteScope } from "../quote-scope";
import { readSettings } from "../settings";
import { usualLastDay } from "../validity";

const createVersion = defineCommand({
  key: "quotes.create-version",
  module: "quotes",
  access: "module",
  permission: "quotes.edit",
  input: createVersionSchema,
  failureCode: "quotes.save-failed",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.version-created"],
  run: async (): Promise<never> => { throw new Error("not implemented"); },
});

export async function createVersionCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<{ versionNumber: number }>> {
  return runCommand(createVersion, input, confirmation);
}
