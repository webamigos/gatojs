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

export interface CallLogWorld {
  alice: { id: string };
  adam: { id: string };
  carol: { id: string };
  bob: { id: string };
  superadmin: { id: string };
  orgA: { id: string };
  orgB: { id: string };
}

export interface SeededCall {
  id?: string;
  organizationId: string;
  credentialId: string;
  credentialType?: string;
  operation?: string;
  method?: string | null;
  status?: number | null;
  outcome?: string;
  reason?: string | null;
  durationMs?: number | null;
  count?: number;
  createdAt: string;
}

export const NOW = new Date("2027-02-15T12:00:00.000Z");
export const HOUR_AGO = "2027-02-15T11:00:00.000Z";
export const KEY_A1 = "0190a000-0000-7000-8000-0000000000c1";
export const KEY_A2 = "0190a000-0000-7000-8000-0000000000c2";
export const KEY_B1 = "0190a000-0000-7000-8000-0000000000c3";
export const DELETED_KEY = "0190a000-0000-7000-8000-0000000000c9";

export const currentSession = { value: null as TestSession | null };

export function callId(number: number): string {
  return `0190a000-0000-7000-8000-${String(number).padStart(12, "0")}`;
}

export async function seedCallLogWorld(): Promise<CallLogWorld> {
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
  await seedApiKey(orgA.id, KEY_A1, "CRM");
  await seedApiKey(orgA.id, KEY_A2, "Warehouse");
  await seedApiKey(orgB.id, KEY_B1, "Shop of B");
  return { alice, adam, carol, bob, superadmin, orgA, orgB };
}

async function seedApiKey(
  organizationId: string,
  id: string,
  name: string,
): Promise<void> {
  await prisma.apiKey.create({
    data: {
      id,
      organizationId,
      name,
      displayPrefix: "gato_live_ab12",
      hashedKey: `hash-${id}`,
      scopes: ["organization:read"],
    },
  });
}

export async function seedCalls(calls: SeededCall[]): Promise<void> {
  for (const call of calls) {
    await prisma.apiCallLog.create({
      data: {
        credentialType: "api_key",
        operation: "organization.read",
        method: "GET",
        status: 200,
        outcome: "ok",
        durationMs: 12,
        correlationId: "0190a000-0000-7000-8000-00000000cccc",
        ...call,
        createdAt: new Date(call.createdAt),
      },
    });
  }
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
