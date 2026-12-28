import type { Workflow } from "../define-workflow";
import {
  reminderWindow,
  runOfMailSentAt,
  type EnteredWindow,
} from "./digest-window";

function reminderConditions(
  { field, since, statuses }: Workflow,
  { lastSentAt, now, timezone }: EnteredWindow,
): object[] {
  const lastRun = runOfMailSentAt(lastSentAt);
  return Object.entries(statuses).flatMap(([status, { remindAfterDays }]) => {
    if (remindAfterDays === undefined) {
      return [];
    }
    const { from, before } = reminderWindow(
      remindAfterDays,
      lastRun,
      now,
      timezone,
    );
    const due = { lt: before, ...(from !== null && { gte: from }) };
    return [{ [field]: status, [since as string]: due }];
  });
}

export function enteredConditions(
  workflow: Workflow,
  window: EnteredWindow,
): object[] {
  const since = workflow.since as string;
  const { lastSentAt, until } = window;
  const started = { [since]: { lte: until } };
  if (lastSentAt === null) {
    return [started];
  }
  return [
    started,
    {
      OR: [
        { [since]: { gt: lastSentAt } },
        ...reminderConditions(workflow, window),
      ],
    },
  ];
}
