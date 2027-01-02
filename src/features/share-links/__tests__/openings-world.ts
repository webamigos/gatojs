import { randomInt } from "node:crypto";
import { inspect } from "node:util";
import { vi } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { auditSinks, moduleSubscribers } from "@/server-registry.generated";
import type { AuditEvent } from "@/shared/lib/audit";
import { auth } from "@/shared/lib/auth";
import type { AnyDomainEvent } from "@/shared/lib/events/define-events";
import { logger } from "@/shared/lib/logger";
import { prisma } from "@/shared/lib/prisma";
import { createUser, resetDatabase } from "@/test/integration/database";
import { request } from "./openings-mocks";
import {
  ORG_A,
  ORG_B,
  OTHER_SECRET,
  OTHER_SECRET_HASH,
  SECRET,
  SECRET_HASH,
} from "./share-links-fixture";

export interface Person {
  id: string;
  role: "user" | "superadmin";
}

export interface World {
  olga: Person;
  paula: Person;
  quinn: Person;
  celina: Person;
  support: Person;
}

type LinkFields = Partial<Prisma.ShareLinkUncheckedCreateInput>;

export const NOW = new Date("2027-03-01T10:00:00.000Z");
export const YESTERDAY = new Date("2027-02-28T10:00:00.000Z");
export const IN_A_MONTH = new Date("2027-04-01T10:00:00.000Z");
export const UNKNOWN_ID = "0190a000-0000-7000-8000-00000000ffff";
export const RECORD_ID = "0190a000-0000-7000-8000-0000000000d1";
export const OTHER_RECORD_ID = "0190a000-0000-7000-8000-0000000000d2";
export const REDIRECT_TO_SIGN_IN = {
  digest: "NEXT_REDIRECT;replace;/sign-in;307;",
};

export const LINK_SECRETS = [
  SECRET,
  SECRET_HASH,
  OTHER_SECRET,
  OTHER_SECRET_HASH,
  "/shared/test/",
  "/shared/form/",
];

export const received: AnyDomainEvent[] = [];
export const audits: AuditEvent[] = [];

function recorderOf(event: string) {
  return {
    id: `share-links.record-${event}`,
    run: async (sent: AnyDomainEvent) => {
      received.push(sent);
    },
  };
}

export function recordTraces(): void {
  (auditSinks as unknown as unknown[]).push(async (event: AuditEvent) => {
    audits.push(structuredClone(event));
  });
  (moduleSubscribers as unknown as object[]).push({
    module: "share-links",
    value: {
      "share-links.created": recorderOf("created"),
      "share-links.opened": recorderOf("opened"),
      "share-links.revoked": recorderOf("revoked"),
    },
  });
}

export function setTime(moment: string): void {
  vi.setSystemTime(new Date(moment));
}

// WHY: the session is read through a dynamic import, and Vitest gives the real module to imports
// that run at the same moment, so a mock of the whole module fails for parallel calls.
function setSession(value: object | null): void {
  vi.spyOn(auth.api, "getSession").mockImplementation(
    (async () => value) as unknown as typeof auth.api.getSession,
  );
}

export function signOut(): void {
  setSession(null);
}

export function signInAs({ id, role }: Person, organizationId: string): void {
  setSession({
    user: { id, role },
    session: { activeOrganizationId: organizationId },
  });
}

async function person(
  name: string,
  role: Person["role"] = "user",
): Promise<Person> {
  const { id } = await createUser({ email: `${name}@example.com`, role });
  return { id, role };
}

export async function createWorld(): Promise<World> {
  received.length = 0;
  audits.length = 0;
  signOut();
  request.headers = new Headers({
    "x-forwarded-for": `10.${randomInt(256)}.${randomInt(256)}.${randomInt(256)}`,
  });
  await resetDatabase();
  const olga = await person("olga");
  const paula = await person("paula");
  const quinn = await person("quinn");
  const celina = await person("celina");
  const support = await person("support", "superadmin");
  await prisma.organization.create({
    data: {
      id: ORG_A,
      name: "Alfa",
      slug: "alfa",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: {
        create: [
          { userId: olga.id, role: "owner" },
          { userId: paula.id, role: "admin" },
          { userId: quinn.id, role: "member" },
        ],
      },
    },
  });
  await prisma.organization.create({
    data: {
      id: ORG_B,
      name: "Beta",
      slug: "beta",
      createdAt: new Date("2026-02-01T00:00:00.000Z"),
      members: { create: [{ userId: celina.id, role: "owner" }] },
    },
  });
  return { olga, paula, quinn, celina, support };
}

export async function seedLink(
  organizationId: string,
  fields: LinkFields = {},
): Promise<string> {
  const { id } = await prisma.shareLink.create({
    data: {
      target: "test.record",
      targetId: RECORD_ID,
      tokenHash: SECRET_HASH,
      expiresAt: IN_A_MONTH,
      createdAt: YESTERDAY,
      ...fields,
      organizationId,
    },
    select: { id: true },
  });
  return id;
}

export async function seedOpening(
  organizationId: string,
  shareLinkId: string,
  result: string,
  openedAt: Date,
): Promise<void> {
  await prisma.shareLinkOpening.create({
    data: { organizationId, shareLinkId, result, openedAt },
  });
}

export function storedLink(organizationId: string, id: string) {
  return prisma.shareLink.findFirst({ where: { organizationId, id } });
}

export function storedOpenings(organizationId: string) {
  return prisma.shareLinkOpening.findMany({
    where: { organizationId },
    orderBy: [{ openedAt: "asc" }, { id: "asc" }],
    select: { shareLinkId: true, result: true, openedAt: true },
  });
}

export async function refuseWritesTo(
  table: "share_links" | "share_link_openings",
): Promise<void> {
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION refuse_share_link_write() RETURNS trigger LANGUAGE plpgsql AS
     $$ BEGIN RAISE EXCEPTION 'the test refuses this write'; END $$`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER refuse_share_link_write BEFORE INSERT OR UPDATE ON ${table}
     FOR EACH ROW EXECUTE FUNCTION refuse_share_link_write()`,
  );
}

export async function allowWrites(): Promise<void> {
  await prisma.$executeRawUnsafe(
    "DROP FUNCTION IF EXISTS refuse_share_link_write() CASCADE",
  );
}

export function listenToLog(): () => string {
  const lines: unknown[] = [];
  for (const level of ["debug", "info", "warn", "error"] as const) {
    vi.spyOn(logger, level).mockImplementation((...line: unknown[]) => {
      lines.push(line);
    });
  }
  return () => inspect(lines, { depth: 10, maxStringLength: null });
}
