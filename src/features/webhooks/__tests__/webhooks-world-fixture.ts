import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createSession,
  createUser,
} from "@/test/integration/database";

interface TestSession {
  user: { id: string; role: string };
  session: {
    id: string;
    activeOrganizationId: string | null;
    impersonatedBy: string | null;
  };
}

export const currentSession = { value: null as TestSession | null };

export interface World {
  alice: { id: string };
  adam: { id: string };
  carol: { id: string };
  bob: { id: string };
  superadmin: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

export async function seedWorld(): Promise<World> {
  const alice = await createUser({ email: "alice@a.example" });
  const adam = await createUser({ email: "adam@a.example" });
  const carol = await createUser({ email: "carol@a.example" });
  const bob = await createUser({ email: "bob@b.example" });
  const superadmin = await createUser({
    email: "service@webamigos.example",
    role: "superadmin",
  });
  const orgA = await createOrganization({
    name: "Org A",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [
      { userId: alice.id, role: "owner" },
      { userId: adam.id, role: "admin" },
      { userId: carol.id, role: "member" },
    ],
  });
  const orgB = await createOrganization({
    name: "Org B",
    createdAt: new Date("2026-02-01T00:00:00.000Z"),
    members: [{ userId: bob.id, role: "owner" }],
  });
  return { alice, adam, carol, bob, superadmin, orgA, orgB };
}

export async function signInAs(
  user: { id: string },
  organization: { id: string },
  options: { role?: string; impersonatedBy?: string } = {},
): Promise<void> {
  const session = await createSession({
    userId: user.id,
    activeOrganizationId: organization.id,
  });
  currentSession.value = {
    user: { id: user.id, role: options.role ?? "user" },
    session: {
      id: session.id,
      activeOrganizationId: organization.id,
      impersonatedBy: options.impersonatedBy ?? null,
    },
  };
}

export async function seedEndpoint(
  organizationId: string,
  overrides: {
    createdById?: string;
    url?: string;
    description?: string;
    events?: string[];
    secretCiphertext?: string;
    enabled?: boolean;
    disabledReason?: string;
    disabledAt?: Date;
    consecutiveFailures?: number;
    firstFailureAt?: Date;
    lastSuccessAt?: Date;
    createdAt?: Date;
  } = {},
): Promise<{ id: string }> {
  return prisma.webhookEndpoint.create({
    data: {
      organizationId,
      url: "https://seeded.example.com/in",
      description: "Seeded",
      events: ["organizations.member-added"],
      secretCiphertext: "seeded-ciphertext",
      enabled: true,
      consecutiveFailures: 0,
      ...overrides,
    },
    select: { id: true },
  });
}

export async function seedEndpoints(
  organizationId: string,
  howMany: number,
): Promise<void> {
  for (let index = 0; index < howMany; index += 1) {
    await seedEndpoint(organizationId);
  }
}

export async function endpointRow(id: string, organizationId: string) {
  return prisma.webhookEndpoint.findUniqueOrThrow({
    where: { id, organizationId },
  });
}

export async function countEndpoints(organizationId: string): Promise<number> {
  return prisma.webhookEndpoint.count({ where: { organizationId } });
}
