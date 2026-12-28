import { prisma } from "@/shared/lib/prisma";
import { createUser } from "@/test/integration/database";

export const ORG_A = "0190a000-0000-7000-8000-00000000a001";
export const ORG_B = "0190a000-0000-7000-8000-00000000b001";

// WHY: made once with better-auth 1.7.31 (better-auth/crypto) for the password Correct-Horse-1,
// so an upgrade that changes the hash of passwords breaks the tests that sign in with it.
export const CORRECT_HORSE_HASH =
  "745fef53599e60a7a13fd872b6bf670c:ab5411c8796cff4e162487ef5a9facf4c91fd719e8517fbce017651e6bcad9d15338be26be2ec603a8815c4bd19bbaa27afc9dbc45202bc2219e4c7303d4c11a";
export const OTHER_HASH =
  "00112233445566778899aabbccddeeff:00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

// WHY: the ids come from uuid.uuid5 of Python 3, for the RFC 9562 URL namespace and the name
// ["old-app",null,"user","17"], as in the tests of importId.
export const ANNA_ID = "958d883a-554d-531e-b6ec-d4f15fbbf01c";
export const MAREK_ID = "becf7963-eb50-56ba-8717-48edfcb4427e";
export const PIOTR_ID = "23949d2b-9c6d-5fbd-8747-a35ed9a9fc24";
export const ANNA_OF_OTHER_APP_ID = "d60a2bb9-32f8-5bfe-a89b-034202c0204b";

export const ANNA = {
  sourceId: "17",
  email: "anna@example.com",
  name: "Anna Nowak",
  status: "active",
  emailVerified: true,
  role: "owner",
  passwordHash: CORRECT_HORSE_HASH,
  createdAt: "2024-03-01T08:00:00.000Z",
};

export const MAREK = {
  sourceId: "18",
  email: "marek@example.com",
  name: "Marek Lis",
  status: "active",
  emailVerified: false,
  role: "member",
  createdAt: "2024-04-02T09:30:00.000Z",
};

export const PIOTR_BLOCKED = {
  sourceId: "19",
  email: "piotr@example.com",
  name: "Piotr Sowa",
  status: "blocked",
  emailVerified: true,
  role: "member",
  passwordHash: CORRECT_HORSE_HASH,
  createdAt: "2024-05-03T10:00:00.000Z",
};

export const MAREK_WITH_HASH = { ...MAREK, passwordHash: CORRECT_HORSE_HASH };
export const MAREK_BLOCKED = { ...MAREK, status: "blocked" };

export function peopleFile(...users: unknown[]) {
  return { source: "old-app", users };
}

export interface PeopleWorld {
  olga: string;
  admin: string;
  celina: string;
}

export async function seedPeopleWorld(): Promise<PeopleWorld> {
  const olga = await createUser({ email: "olga@example.com" });
  const admin = await createUser({ email: "admin@example.com", role: "admin" });
  const celina = await createUser({ email: "celina@example.com" });
  await prisma.organization.create({
    data: {
      id: ORG_A,
      name: "Acme",
      slug: "acme",
      members: { create: [{ userId: olga.id, role: "owner" }] },
    },
  });
  await prisma.organization.create({
    data: {
      id: ORG_B,
      name: "Beta",
      slug: "beta",
      members: { create: [{ userId: celina.id, role: "owner" }] },
    },
  });
  return { olga: olga.id, admin: admin.id, celina: celina.id };
}

export async function accountTables() {
  return {
    users: await prisma.user.findMany({ orderBy: { id: "asc" } }),
    accounts: await prisma.account.findMany({ orderBy: { id: "asc" } }),
    members: await prisma.member.findMany({ orderBy: { id: "asc" } }),
    sessions: await prisma.session.findMany({ orderBy: { id: "asc" } }),
    verifications: await prisma.verification.findMany({
      orderBy: { id: "asc" },
    }),
  };
}

export async function membershipsOf(userId: string) {
  return prisma.member.findMany({
    where: { userId },
    orderBy: { organizationId: "asc" },
    select: { organizationId: true, role: true },
  });
}

export async function addToOrganization(
  organizationId: string,
  userId: string,
  role: string,
): Promise<void> {
  await prisma.member.create({ data: { organizationId, userId, role } });
}

export async function credentialsOf(userId: string) {
  return prisma.account.findMany({
    where: { userId },
    select: { providerId: true, accountId: true, password: true },
  });
}

export interface PeopleRun {
  organizationSlug?: string;
  actorEmail?: string;
  allowOwners?: boolean;
  addMemberships?: boolean;
  dryRun?: boolean;
}

export async function importFile(content: unknown, run: PeopleRun = {}) {
  const { importPeople } = await import("../lib/admin-import-users");
  return importPeople({
    content,
    organizationSlug: "acme",
    actorEmail: "olga@example.com",
    allowOwners: true,
    addMemberships: false,
    dryRun: false,
    ...run,
  });
}
