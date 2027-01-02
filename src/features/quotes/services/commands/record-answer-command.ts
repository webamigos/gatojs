"use server";

import { auditTransition } from "@/features/workflows/api";
import { defineCommand } from "@/shared/lib/commands/define-command";
import { runCommand } from "@/shared/lib/commands/run-command";
import { prisma } from "@/shared/lib/prisma";
import {
  calendarDayInTimeZone,
  startOfDayInTimeZone,
} from "@/shared/lib/timezone";
import type { OperationResult } from "@/shared/types/common";
import { recordAnswerSchema } from "../../contracts/answer.schemas";
import type { SavedAnswer } from "../../contracts/answer.types";
import { quoteWorkflow } from "../../quote-workflow";
import { findVersion } from "../find-version";
import { refusal } from "../quote-client";
import { answerPayloads, answerRefusal, saveAnswer } from "../save-answer";

function isPossibleDay(
  day: string,
  sentAt: Date | null,
  timezone: string,
): boolean {
  return (
    sentAt !== null &&
    day >= calendarDayInTimeZone(sentAt, timezone) &&
    day <= calendarDayInTimeZone(new Date(), timezone)
  );
}

const recordAnswer = defineCommand({
  key: "quotes.record-answer",
  module: "quotes",
  access: "module",
  permission: "quotes.send",
  input: recordAnswerSchema,
  failureCode: "quotes.answer-not-saved",
  deniedCode: "core.denied",
  invalidInputCode: () => "core.invalid-input",
  events: ["quotes.status-changed", "quotes.accepted", "quotes.rejected"],
  run: async (
    { versionId, day, ...answer },
    context,
    emit,
  ): Promise<OperationResult<SavedAnswer>> => {
    const { timezone, userId } = context;
    const isAccepted = answer.answer === "accepted";
    const change = await prisma.$transaction(async (tx) => {
      const version = await findVersion(tx, context, versionId);
      const code = answerRefusal(version, timezone);
      if (code !== null) {
        throw refusal(code);
      }
      if (!isPossibleDay(day, version.sentAt, timezone)) {
        throw refusal("core.invalid-input");
      }
      const saved = await saveAnswer(
        tx,
        context,
        version,
        isAccepted ? "record-acceptance" : "record-rejection",
        {
          ...answer,
          answeredAt: startOfDayInTimeZone(day, timezone),
          channel: "recorded",
          recordedById: userId,
        },
      );
      const payloads = answerPayloads(version, saved);
      await emit("quotes.status-changed", payloads.statusChanged, { tx });
      if (isAccepted) {
        await emit("quotes.accepted", payloads.accepted, { tx });
      } else {
        await emit("quotes.rejected", payloads.rejected, { tx });
      }
      return saved;
    });
    await auditTransition(quoteWorkflow, context, change);
    return { success: true, data: { answeredOn: day } };
  },
});

export async function recordAnswerCommand(
  input: unknown,
  confirmation?: unknown,
): Promise<OperationResult<SavedAnswer>> {
  return runCommand(recordAnswer, input, confirmation);
}
