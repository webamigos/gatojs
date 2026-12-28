import { errorNameOf } from "@/shared/lib/error-name";
import { emitEvent } from "@/shared/lib/events/emit-event";
import type {
  EventName,
  EventPayload,
} from "@/shared/lib/events/define-events";
import type { EmitResult } from "@/shared/lib/events/event-bus";
import { JobFailure, type OrganizationJobContext } from "@/shared/lib/jobs";
import { isModuleEnabled } from "@/shared/lib/modules/require-module-enabled";
import { prisma } from "@/shared/lib/prisma";
import { DomainError } from "@/shared/utils/error-handling";
import type { RegisteredWorkflow } from "../../register";
import {
  automaticTransitions,
  type AutomaticTransition,
} from "../automatic-transitions";
import { commitTransition, type Announce } from "../commit-transition";
import { overdueBefore } from "../overdue-before";
import { registeredWorkflows } from "../registry";
import {
  readIdsAfter,
  readWaitingBlock,
  type WaitingFilter,
} from "../status-model";

const PAGE_SIZE = 100;

// WHY: a refusal with one of these codes can also come from onTransition, about another record.
const CODES_OF_A_CHANGED_RECORD: readonly (string | undefined)[] = [
  "workflows.status-changed",
  "workflows.record-not-found",
];

interface OverdueSearch {
  entry: RegisteredWorkflow;
  transition: AutomaticTransition;
  filter: WaitingFilter;
}

type Result = "expired" | "refused" | "failed" | "changed";

interface Outcome {
  result: Result;
  refusalCode?: string;
}

type Tally = Record<Result, number>;

function emptyTally(): Tally {
  return { expired: 0, refused: 0, failed: 0, changed: 0 };
}

function withoutPerson(job: OrganizationJobContext): OrganizationJobContext {
  return { ...job, actorUserId: null, serviceMode: false };
}

function overdueSearches(
  { organizationId, timezone }: OrganizationJobContext,
  entry: RegisteredWorkflow,
  now: Date,
): OverdueSearch[] {
  const { workflow, where } = entry;
  return automaticTransitions(workflow).map((transition) => {
    const sinceBefore = overdueBefore(transition.afterDays, now, timezone);
    const overdue = { [workflow.since as string]: { lt: sinceBefore } };
    const narrowedBy = [where?.({ userId: null }) ?? {}, overdue];
    return {
      entry,
      transition,
      filter: { organizationId, statuses: [transition.from], narrowedBy },
    };
  });
}

// WHY: the next page starts after the last id, so a record that stays is not read again.
async function* overdueIds({
  entry: { workflow },
  filter,
}: OverdueSearch): AsyncGenerator<string> {
  let page = await readIdsAfter(prisma, workflow, filter, null, PAGE_SIZE);
  while (page.length > 0) {
    yield* page;
    const last = page[page.length - 1];
    page =
      page.length < PAGE_SIZE
        ? []
        : await readIdsAfter(prisma, workflow, filter, last, PAGE_SIZE);
  }
}

// WHY: register.ts accepts only an event that carries StatusTransition, but the type of its name
// is a union that is empty in a project without such an event.
function announceIn(
  job: OrganizationJobContext,
  { event }: RegisteredWorkflow,
): Announce<EmitResult> {
  return (tx, change) =>
    emitEvent(
      job,
      event as EventName,
      change as unknown as EventPayload<EventName>,
      { tx },
    );
}

async function isStillOverdue(
  { entry: { workflow }, filter }: OverdueSearch,
  recordId: string,
): Promise<boolean> {
  const found = await readWaitingBlock(prisma, workflow, filter, [recordId]);
  return found.length > 0;
}

async function moveOn(
  job: OrganizationJobContext,
  search: OverdueSearch,
  recordId: string,
): Promise<Outcome> {
  const { entry, transition, filter } = search;
  const { name, from } = transition;
  try {
    await commitTransition(
      entry.workflow,
      job,
      { recordId, transition: name, from },
      announceIn(job, entry),
      { narrowedBy: filter.narrowedBy },
    );
    return { result: "expired" };
  } catch (error) {
    if (!(error instanceof DomainError)) {
      throw error;
    }
    const mayHaveChanged = CODES_OF_A_CHANGED_RECORD.includes(error.code);
    return mayHaveChanged && !(await isStillOverdue(search, recordId))
      ? { result: "changed" }
      : { result: "refused", refusalCode: error.code };
  }
}

function logFailure(
  { log, organizationId }: OrganizationJobContext,
  { workflow }: RegisteredWorkflow,
  error: unknown,
  record: { recordId?: string } = {},
): void {
  log.error("An automatic transition failed", {
    code: "WORKFLOW_EXPIRE_FAILED",
    workflow: workflow.key,
    organizationId,
    ...record,
    err: errorNameOf(error),
  });
}

function logRefused(
  { log, organizationId }: OrganizationJobContext,
  { workflow }: RegisteredWorkflow,
  refused: number,
  codes: ReadonlySet<string>,
): void {
  if (refused > 0) {
    log.info("Overdue records refused the automatic transition", {
      code: "WORKFLOW_EXPIRE_REFUSED",
      workflow: workflow.key,
      organizationId,
      refused,
      codes: [...codes].toSorted(),
    });
  }
}

async function expireRecord(
  job: OrganizationJobContext,
  search: OverdueSearch,
  recordId: string,
): Promise<Outcome> {
  try {
    return await moveOn(job, search, recordId);
  } catch (error) {
    logFailure(job, search.entry, error, { recordId });
    return { result: "failed" };
  }
}

async function expireInWorkflow(
  job: OrganizationJobContext,
  entry: RegisteredWorkflow,
  now: Date,
): Promise<Tally> {
  const tally = emptyTally();
  const refusalCodes = new Set<string>();
  try {
    for (const search of overdueSearches(job, entry, now)) {
      for await (const recordId of overdueIds(search)) {
        job.signal.throwIfAborted();
        const { result, refusalCode } = await expireRecord(
          job,
          search,
          recordId,
        );
        tally[result] += 1;
        if (refusalCode !== undefined) {
          refusalCodes.add(refusalCode);
        }
      }
    }
  } catch (error) {
    job.signal.throwIfAborted();
    logFailure(job, entry, error);
    tally.failed += 1;
  } finally {
    logRefused(job, entry, tally.refused, refusalCodes);
  }
  return tally;
}

export async function expireOverdue(
  _payload: Record<string, never>,
  ctx: OrganizationJobContext,
): Promise<{ expired: number; refused: number }> {
  const now = new Date();
  const job = withoutPerson(ctx);
  const entries = await registeredWorkflows();
  const total = emptyTally();
  for (const entry of entries) {
    if (isModuleEnabled(entry.workflow.module)) {
      const { expired, refused, failed } = await expireInWorkflow(
        job,
        entry,
        now,
      );
      total.expired += expired;
      total.refused += refused;
      total.failed += failed;
    }
  }
  if (total.failed > 0) {
    throw new JobFailure(
      `${total.failed} automatic transitions or workflows failed`,
      { retryable: true },
    );
  }
  return { expired: total.expired, refused: total.refused };
}
