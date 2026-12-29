import { defaultLocale } from "@/i18n/config";
import { loadMessages } from "@/i18n/load-messages";
import { gatoConfig } from "@/server-registry.generated";
import { isSuspended } from "@/shared/lib/auth/account-status";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { resolveMemberRole } from "@/shared/lib/auth/role-catalog";
import { ORG_ROLES } from "@/shared/lib/auth/roles";
import { isId, newId } from "@/shared/lib/ids";
import {
  enqueueJob,
  runInJobScope,
  type OrganizationJobContext,
} from "@/shared/lib/jobs";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { resolveTimezone } from "@/shared/lib/timezone";
import {
  checkImportRows,
  type CheckedRow,
  type ImportProblem,
  type ImportRows,
} from "./check-import-rows";
import type {
  ImportDefinition,
  ImportRowResult,
  ImportStepContext,
  ImportTransaction,
} from "./define-import";
import { importErrorName } from "./import-error-name";
import { importId } from "./import-id";
import { ImportRefusedError } from "./import-refused-error";
import {
  dropCollectedAudit,
  runInImportScope,
  writeCollectedAudit,
  type ImportScope,
} from "./import-scope";

const DEFAULT_TIMEOUT_MS = 60 * 60 * 1000;

export interface RunImportInput {
  organizationId: string;
  actorUserId: string;
  rows: ImportRows;
  users?: Readonly<Record<string, string>>;
  dryRun?: boolean;
  timeoutMs?: number;
}

export interface ImportFailure {
  step: string;
  row: number;
  sourceId: string | null;
  error: string;
}

export interface ImportReport {
  dryRun: boolean;
  created: number;
  skipped: number;
  problems: ImportProblem[];
  failure: ImportFailure | null;
  eventsDropped: number;
  auditDropped: number;
  unknownAuthors: number;
}

type WriteRow = (
  tx: ImportTransaction,
  row: CheckedRow,
) => Promise<ImportRowResult>;

class DryRunEnd extends Error {
  name = "DryRunEnd";

  constructor(readonly failure: ImportFailure | null) {
    super("the dry run is rolled back");
  }
}

async function readTimezone(organizationId: string): Promise<string> {
  const organization = isId(organizationId)
    ? await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { timezone: true },
      })
    : null;
  if (organization === null) {
    throw new ImportRefusedError(
      "unknown-organization",
      `There is no organization ${organizationId}`,
    );
  }
  return resolveTimezone(organization.timezone, gatoConfig.timezone);
}

async function mayImport(
  organizationId: string,
  userId: string,
): Promise<boolean> {
  if (!isId(userId)) {
    return false;
  }
  const member = await prisma.member.findFirst({
    where: { organizationId, userId },
    select: { role: true, user: true },
  });
  return (
    member !== null &&
    !isSuspended(member.user, new Date()) &&
    resolveMemberRole(roleCatalog, member.role).base !== ORG_ROLES.MEMBER
  );
}

async function assertMayImport(
  organizationId: string,
  userId: string,
): Promise<void> {
  if (!(await mayImport(organizationId, userId))) {
    throw new ImportRefusedError(
      "actor-not-allowed",
      "The person who runs an import must be an active owner or administrator of the organization",
    );
  }
}

function jobContext(
  { organizationId, actorUserId }: RunImportInput,
  timezone: string,
): OrganizationJobContext {
  const origin = { organizationId, actorUserId, serviceMode: false };
  return Object.freeze({
    ...origin,
    timezone,
    enqueuedAt: new Date(),
    jobId: newId(),
    attempt: 1,
    maxAttempts: 1,
    signal: new AbortController().signal,
    log: logger,
    progress: async () => undefined,
    enqueue: (name, payload, options) =>
      enqueueJob(origin, name, payload, options),
  } satisfies OrganizationJobContext);
}

function stepContext(
  source: string,
  { organizationId, users = {} }: RunImportInput,
  job: OrganizationJobContext,
  report: ImportReport,
): ImportStepContext {
  const userIds = new Map(Object.entries(users));
  return {
    organizationId,
    job,
    id: (type, id) => importId({ source, type, id, organizationId }),
    userId: (sourceId) => {
      const userId = userIds.get(sourceId) ?? null;
      if (userId === null) {
        report.unknownAuthors += 1;
      }
      return userId;
    },
  };
}

// WHY: after a database error that a step swallowed, Postgres refuses every further query of the
// transaction. This query makes the row that caused it fail, before the row is counted.
async function assertTransactionWorks(
  tx: ImportTransaction,
  organizationId: string,
): Promise<void> {
  await tx.organization.findUnique({
    where: { id: organizationId },
    select: { id: true },
  });
}

async function writeUntilFailure(
  rows: readonly CheckedRow[],
  report: ImportReport,
  write: (row: CheckedRow) => Promise<ImportRowResult>,
  messages: Record<string, unknown>,
): Promise<ImportFailure | null> {
  for (const row of rows) {
    try {
      report[await write(row)] += 1;
    } catch (error) {
      return {
        step: row.step.name,
        row: row.row,
        sourceId: row.sourceId,
        error: importErrorName(error, messages),
      };
    }
  }
  return null;
}

async function rehearse(
  rows: readonly CheckedRow[],
  report: ImportReport,
  write: WriteRow,
  timeout: number,
  messages: Record<string, unknown>,
): Promise<ImportFailure | null> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        throw new DryRunEnd(
          await writeUntilFailure(
            rows,
            report,
            (row) => write(tx, row),
            messages,
          ),
        );
      },
      { timeout },
    );
  } catch (error) {
    if (error instanceof DryRunEnd) {
      return error.failure;
    }
    throw error;
  }
}

async function saveRow(
  row: CheckedRow,
  scope: ImportScope,
  write: WriteRow,
  timeout: number,
): Promise<ImportRowResult> {
  try {
    return await prisma.$transaction((tx) => write(tx, row), { timeout });
  } catch (error) {
    dropCollectedAudit(scope);
    throw error;
  } finally {
    await writeCollectedAudit(scope);
  }
}

export async function runImport(
  definition: ImportDefinition,
  input: RunImportInput,
): Promise<ImportReport> {
  const { organizationId, actorUserId, dryRun = true } = input;
  const { timeoutMs = DEFAULT_TIMEOUT_MS } = input;
  const timezone = await readTimezone(organizationId);
  await assertMayImport(organizationId, actorUserId);
  const { rows, problems } = await checkImportRows(definition, input.rows);
  const report: ImportReport = {
    dryRun,
    created: 0,
    skipped: 0,
    problems,
    failure: null,
    eventsDropped: 0,
    auditDropped: 0,
    unknownAuthors: 0,
  };
  if (problems.length > 0) {
    return report;
  }
  const messages = await loadMessages(defaultLocale);

  const job = jobContext(input, timezone);
  const ctx = stepContext(definition.key, input, job, report);
  const write: WriteRow = async (tx, { step, data }) => {
    const result = await step.write(tx, data, ctx);
    await assertTransactionWorks(tx, organizationId);
    return result;
  };

  return runInOrganizationScope(organizationId, () =>
    runInJobScope(() =>
      runInImportScope({ dryRun }, async (scope) => {
        const failure = dryRun
          ? await rehearse(rows, report, write, timeoutMs, messages)
          : await writeUntilFailure(
              rows,
              report,
              (row) => saveRow(row, scope, write, timeoutMs),
              messages,
            );
        const { eventsDropped, auditDropped } = scope;
        return { ...report, failure, eventsDropped, auditDropped };
      }),
    ),
  );
}
