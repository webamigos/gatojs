import { beforeEach, describe, expect, it, vi } from "vitest";

const { database, emitted } = vi.hoisted(() => ({
  emitted: [] as unknown[],
  database: {
    storedConsents: [] as unknown[],
    consentReads: [] as unknown[],
    tokenDeletes: [] as unknown[],
    ownDeletes: [] as unknown[],
  },
}));

vi.mock("@/gato.config", () => ({ default: {} }));
vi.mock("@/shared/lib/prisma", () => {
  const remember = (list: unknown[]) => async (args: { where: unknown }) => {
    list.push(args.where);
    return { count: 0 };
  };
  const prisma = {
    oauthClient: { updateMany: async () => ({ count: 0 }) },
    oauthConsent: {
      updateManyAndReturn: async (args: { where: unknown }) => {
        database.consentReads.push(args.where);
        return database.storedConsents;
      },
      deleteMany: async () => ({ count: 0 }),
    },
    verification: {
      findMany: async () => [],
      deleteMany: async () => ({ count: 0 }),
    },
    oauthAccessToken: { deleteMany: remember(database.tokenDeletes) },
    oauthRefreshToken: { deleteMany: remember(database.tokenDeletes) },
    mcpConnectSelection: { deleteMany: remember(database.ownDeletes) },
    mcpGrantActivity: { deleteMany: remember(database.ownDeletes) },
    $transaction: (work: (tx: unknown) => Promise<unknown>) => work(prisma),
  };
  return { prisma };
});

vi.mock("@/shared/lib/events/emit-event", () => ({
  emitEvent: async (origin: unknown, name: unknown, payload: unknown) => {
    emitted.push({ origin, name, payload });
  },
}));

import type { UserDomainEvent } from "@/shared/lib/events/define-events";
import { subscribers } from "../subscribers";

type Subscriber = {
  id: string;
  runsWhileModuleDisabled?: boolean;
  run(event: UserDomainEvent): Promise<void> | void;
};

const SESSION_EVENTS = [
  "users.sessions-revoked",
  "account.sessions-revoked",
] as const;

function subscriberOf(name: string): Subscriber | undefined {
  return (subscribers as unknown as Record<string, Subscriber | undefined>)[
    name
  ];
}

function userEvent(name: string, payload: object): UserDomainEvent {
  return {
    id: "event-1",
    occurredAt: "2027-01-15T10:00:00.000Z",
    name,
    scope: "user",
    organizationId: null,
    actorUserId: "admin-1",
    serviceMode: false,
    impersonatedBy: null,
    payload,
  };
}

beforeEach(() => {
  emitted.length = 0;
  database.storedConsents = [];
  database.consentReads.length = 0;
  database.tokenDeletes.length = 0;
  database.ownDeletes.length = 0;
});

describe("the subscribers that end connected apps when sessions end", () => {
  it.each(SESSION_EVENTS)("%s has a subscriber", (name) => {
    expect(subscriberOf(name)).toBeDefined();
  });

  it.each(SESSION_EVENTS)(
    "%s ends the apps while the module is off",
    (name) => {
      expect(subscriberOf(name)?.runsWhileModuleDisabled).toBe(true);
    },
  );

  it.each([
    ["users.sessions-revoked", { userId: "u1" }],
    ["account.sessions-revoked", { userId: "u1", currentSessionKept: false }],
    ["account.sessions-revoked", { userId: "u1", currentSessionKept: true }],
  ])(
    "%s with %j deletes every app of the person, whatever the app and organization",
    async (name, payload) => {
      await subscriberOf(name)?.run(userEvent(name, payload));

      const everyAppOfU1 = {
        userId: "u1",
        clientId: undefined,
        referenceId: undefined,
      };
      expect(database.consentReads).toStrictEqual([everyAppOfU1]);
      expect(database.tokenDeletes).toStrictEqual([everyAppOfU1, everyAppOfU1]);
      expect(database.ownDeletes).toStrictEqual([
        { userId: "u1", clientId: undefined, organizationId: undefined },
        { userId: "u1", clientId: undefined, organizationId: undefined },
      ]);
    },
  );

  it.each(SESSION_EVENTS)(
    "%s tells the organization of each ended app that its credentials changed",
    async (name) => {
      database.storedConsents = [
        {
          id: "consent-1",
          userId: "u1",
          clientId: "c1",
          referenceId: "0b6f3c1e-8d4a-4f2b-9c7e-1a2b3c4d5e6f",
        },
      ];

      await subscriberOf(name)?.run(
        userEvent(name, { userId: "u1", currentSessionKept: false }),
      );

      expect(emitted).toEqual([
        {
          origin: {
            organizationId: "0b6f3c1e-8d4a-4f2b-9c7e-1a2b3c4d5e6f",
            actorUserId: "admin-1",
            serviceMode: false,
            impersonatedBy: null,
          },
          name: "mcp.disconnected",
          payload: {
            userId: "u1",
            clientId: "c1",
            reason: "credentials-changed",
          },
        },
      ]);
    },
  );
});
