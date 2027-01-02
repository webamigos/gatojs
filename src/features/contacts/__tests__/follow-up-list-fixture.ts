import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import type { World } from "./contacts-fixture";
import { seedFollowUp, seedReason } from "./follow-ups-fixture";

export interface Parties {
  companyId: string;
  personId: string;
}

type Kind = "company" | "person" | "both";

export function aboutKind(
  { companyId, personId }: Parties,
  kind: Kind,
): { companyId?: string; personId?: string } {
  if (kind === "both") {
    return { companyId, personId };
  }
  return kind === "company" ? { companyId } : { personId };
}

export interface NumberedRow {
  number: number;
  id: string;
  dueOn: string;
  kind: Kind;
}

export async function seedNumbered(
  organizationId: string,
  assigneeId: string,
  parties: Parties,
  rows: readonly NumberedRow[],
): Promise<void> {
  await withoutTenantScope("test seed", () =>
    prisma.followUp.createMany({
      data: rows.map(({ number, id, dueOn, kind }) => ({
        id,
        organizationId,
        assigneeId,
        note: String(number),
        dueOn: new Date(`${dueOn}T00:00:00.000Z`),
        ...aboutKind(parties, kind),
      })),
    }),
  );
}

export interface SeededReasons {
  noAnswer: string;
  quoteSent: string;
  late: string;
}

export async function seedWorkOfThreePeople(
  { orgA, marek, olga }: World,
  parties: Parties,
): Promise<SeededReasons> {
  const noAnswer = await seedReason(orgA, "No answer");
  const quoteSent = await seedReason(orgA, "Quote sent");
  const late = await seedReason(orgA, "late");
  const overdue = "2027-03-01";
  const today = "2027-03-02";
  const later = "2027-03-03";
  const rows: [string | null, string | null, string, Kind][] = [
    [marek.id, noAnswer, overdue, "company"],
    [marek.id, noAnswer, overdue, "person"],
    [marek.id, noAnswer, overdue, "both"],
    [marek.id, noAnswer, today, "company"],
    [marek.id, quoteSent, today, "person"],
    [marek.id, quoteSent, today, "both"],
    [marek.id, quoteSent, later, "company"],
    [marek.id, null, later, "person"],
    [marek.id, null, later, "both"],
    [marek.id, null, later, "company"],
    [marek.id, null, later, "person"],
    [marek.id, null, overdue, "both"],
    [olga.id, noAnswer, today, "company"],
    [olga.id, noAnswer, today, "person"],
    [olga.id, quoteSent, overdue, "company"],
    [olga.id, null, today, "both"],
    [olga.id, quoteSent, later, "person"],
    [olga.id, quoteSent, later, "both"],
    [olga.id, null, later, "company"],
    [null, quoteSent, later, "person"],
    [null, quoteSent, later, "company"],
    [null, quoteSent, later, "both"],
    [null, null, overdue, "person"],
    [null, noAnswer, overdue, "both"],
  ];
  for (const [assigneeId, reasonId, dueOn, kind] of rows) {
    await seedFollowUp(orgA, dueOn, {
      assigneeId,
      reasonId,
      ...aboutKind(parties, kind),
    });
  }
  return { noAnswer, quoteSent, late };
}
