import type { OrganizationJobContext } from "@/shared/lib/jobs";
import { runInJobScope } from "@/shared/lib/jobs/job-scope";
import { createTestJobContext } from "@/shared/lib/jobs/testing";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope/organization-scope";
import { jobs } from "../jobs";
import { pruneInquiries } from "../services/prune-inquiries";
import { SAVED_AT } from "./inquiries-fixture";

type JobRun = Partial<Pick<OrganizationJobContext, "signal" | "log">>;

function contextOf(organizationId: string, changes: JobRun) {
  return {
    ...createTestJobContext({
      organizationId,
      timezone: "Europe/Warsaw",
      enqueuedAt: new Date(),
    }),
    ...changes,
    organizationId,
  };
}

export function runPrune(
  organizationId: string,
  options: JobRun = {},
): Promise<{ deleted: number }> {
  return runInOrganizationScope(organizationId, () =>
    runInJobScope(() => pruneInquiries({}, contextOf(organizationId, options))),
  );
}

export function runDeclaredPrune(organizationId: string): Promise<void> {
  return runInOrganizationScope(organizationId, () =>
    runInJobScope(async () => {
      await jobs["inquiries.prune"].run({}, contextOf(organizationId, {}));
    }),
  );
}

export async function keepFor(
  organizationId: string,
  keepMonths: number,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.inquirySettings.create({
      data: {
        organizationId,
        keepMonths,
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
      },
    }),
  );
}

export async function seedChange(
  organizationId: string,
  recordId: string,
  workflow = "inquiries.inquiry",
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.statusChange.create({
      data: {
        organizationId,
        recordId,
        workflow,
        transition: "finish",
        fromStatus: "new",
        toStatus: "done",
      },
    }),
  );
}

export async function storedIds(): Promise<string[]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.inquiry.findMany({ select: { id: true }, orderBy: { id: "asc" } }),
  );
  return rows.map(({ id }) => id);
}

export async function historyIds(): Promise<[string, string][]> {
  const rows = await withoutTenantScope("test assertion", () =>
    prisma.statusChange.findMany({
      select: { workflow: true, recordId: true },
      orderBy: [{ recordId: "asc" }, { workflow: "asc" }],
    }),
  );
  return rows.map(({ workflow, recordId }) => [workflow, recordId]);
}

export const LONG_AGO = new Date("2026-02-01T10:00:00.000Z");

export async function seedManyDone(
  organizationId: string,
  formId: string,
  count: number,
): Promise<string[]> {
  const ids = Array.from(
    { length: count },
    (_, index) => `01a27925-0900-7000-8000-${String(index).padStart(12, "0")}`,
  );
  await withoutTenantScope("test seed", async () => {
    await prisma.inquiry.createMany({
      data: ids.map((id) => ({
        id,
        organizationId,
        formId,
        email: "anna@example.com",
        name: "Anna Nowak",
        message: "How much is the cable?",
        status: "done",
        statusSince: LONG_AGO,
      })),
    });
    await prisma.statusChange.createMany({
      data: ids.map((recordId) => ({
        organizationId,
        recordId,
        workflow: "inquiries.inquiry",
        toStatus: "done",
      })),
    });
  });
  return ids;
}

export async function refuseDeletes(
  id: string,
  comparison: "=" | "<=" = "=",
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_inquiries_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'Anna Nowak anna@example.com refuses this delete'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_inquiries_delete BEFORE DELETE ON inquiries
     FOR EACH ROW WHEN (OLD.id ${comparison} '${id}'::uuid)
     EXECUTE FUNCTION refuse_inquiries_write()`,
  );
}

// WHY: the second inquiry changes between the moment the job reads it and the moment it deletes it.
export async function reopenAfterDeleteOf(
  deletedId: string,
  reopenedId: string,
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE OR REPLACE FUNCTION refuse_inquiries_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN
       UPDATE inquiries SET status = 'in_progress' WHERE id = '${reopenedId}'::uuid;
       RETURN NULL;
     END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER reopen_inquiry AFTER DELETE ON inquiries
     FOR EACH ROW WHEN (OLD.id = '${deletedId}'::uuid)
     EXECUTE FUNCTION refuse_inquiries_write()`,
  );
}
