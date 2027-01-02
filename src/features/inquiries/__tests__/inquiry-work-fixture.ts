import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { changeStatusCommand } from "../services/commands/change-status-command";
import { refused, SAVED_AT, type Person } from "./inquiries-fixture";

export const INQUIRY_NOT_FOUND = refused(
  "inquiries.not-found",
  "This inquiry does not exist",
);
export const RESULT_MISSING = refused(
  "inquiries.result-missing",
  "Choose how the inquiry ended",
);
export const STATUS_RECORD_NOT_FOUND = refused(
  "workflows.record-not-found",
  "The record was not found",
);
export const STATUS_CHANGED = refused(
  "workflows.status-changed",
  "The status has changed in the meantime. Check it and try again",
);
export const NOT_ALLOWED = refused(
  "workflows.transition-not-allowed",
  "This change is not possible in the current status",
);

export async function seedInquiry(
  organizationId: string,
  formId: string,
  fields: Partial<Prisma.InquiryUncheckedCreateInput> = {},
): Promise<string> {
  const { id } = await withoutTenantScope("test seed", () =>
    prisma.inquiry.create({
      data: {
        email: "anna@example.com",
        name: "Anna Nowak",
        phone: "+48 600 700 800",
        company: "Northwind",
        message: "How much is the cable?",
        consentText: "I agree to an answer by email",
        statusSince: SAVED_AT,
        createdAt: SAVED_AT,
        updatedAt: SAVED_AT,
        ...fields,
        organizationId,
        formId,
      },
      select: { id: true },
    }),
  );
  return id;
}

export async function changeStoredInquiry(
  id: string,
  data: Prisma.InquiryUncheckedUpdateManyInput,
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.inquiry.updateMany({ where: { id }, data }),
  );
}

export function storedInquiry(id: string) {
  return withoutTenantScope("test assertion", () =>
    prisma.inquiry.findFirstOrThrow({ where: { id } }),
  );
}

export function storedHistory() {
  return withoutTenantScope("test assertion", () =>
    prisma.statusChange.findMany({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: {
        organizationId: true,
        workflow: true,
        recordId: true,
        transition: true,
        fromStatus: true,
        toStatus: true,
        actorUserId: true,
        serviceMode: true,
        keptValues: true,
      },
    }),
  );
}

export function changeStatus(
  recordId: string,
  transition: string,
  from: string,
  values?: Record<string, unknown>,
  confirmation?: unknown,
) {
  return changeStatusCommand(
    {
      recordId,
      transition,
      from,
      ...(values === undefined ? {} : { values }),
    },
    confirmation,
  );
}

export async function joinOrganization(
  { id }: Person,
  organizationId: string,
  role = "member",
): Promise<void> {
  await prisma.member.create({ data: { organizationId, userId: id, role } });
}

export async function leaveOrganization(
  { id }: Person,
  organizationId: string,
): Promise<void> {
  await prisma.member.deleteMany({ where: { userId: id, organizationId } });
}

export async function giveRole(
  { id }: Person,
  organizationId: string,
  role: string,
): Promise<void> {
  await prisma.member.updateMany({
    where: { userId: id, organizationId },
    data: { role },
  });
}
