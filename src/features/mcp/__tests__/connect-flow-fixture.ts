import type { Prisma } from "@/generated/prisma/client";

export const USER_ID = "0190a000-0000-7000-8000-0000000000a1";
export const SESSION_ID = "0190a000-0000-7000-8000-0000000000c1";
export const ALFA_ID = "0190a000-0000-7000-8000-0000000000b1";
export const BETA_ID = "0190a000-0000-7000-8000-0000000000b2";
export const CONNECTION = {
  sessionId: SESSION_ID,
  userId: USER_ID,
  clientId: "client-1",
};
export const REQUEST_QUERY =
  "client_id=client-1&redirect_uri=https%3A%2F%2Fclient.example%2Fcb&scope=mcp%3Aread+offline_access";

interface Membership {
  organization: { id: string; name: string };
  role: string;
  banned: boolean;
}

interface ConnectFlow {
  state: { query: string; postLoginClearedForSession?: string } | null;
  memberships: Membership[];
  selection: { organizationId: string; createdAt: Date } | null;
}

export const flow: ConnectFlow = {
  state: null,
  memberships: [],
  selection: null,
};

export function membershipIn(
  organizationId: string,
  changed: Partial<Membership> = {},
): Membership {
  return {
    organization: { id: organizationId, name: `Name of ${organizationId}` },
    role: "member",
    banned: false,
    ...changed,
  };
}

export function resetFlow(): void {
  flow.state = {
    query: REQUEST_QUERY,
    postLoginClearedForSession: SESSION_ID,
  };
  flow.memberships = [membershipIn(ALFA_ID)];
  flow.selection = null;
}

// WHY: the database and the state the OAuth library keeps for a request are the only fakes; which
// organization a person may connect is decided by the real code.
export const flowPrisma = {
  member: {
    findMany: async () =>
      flow.memberships.map(({ role, organization }) => ({
        role,
        organization,
      })),
    findFirst: async ({ where }: { where: Prisma.MemberWhereInput }) => {
      const found = flow.memberships.find(
        ({ organization }) =>
          where.userId === USER_ID && organization.id === where.organizationId,
      );
      return found === undefined
        ? null
        : {
            role: found.role,
            user: { banned: found.banned, banExpires: null },
          };
    },
  },
  mcpConnectSelection: { findFirst: async () => flow.selection },
  oauthClient: { findUnique: async () => ({ name: "Claude" }) },
};

export const flowState = { getOAuthProviderState: async () => flow.state };
