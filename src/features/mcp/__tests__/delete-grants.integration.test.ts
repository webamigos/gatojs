import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("./failing-database-fixture")).withFailures(
    await importOriginal(),
  ),
);

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/shared/lib/prisma";
import { runInOrganizationScope } from "@/shared/lib/tenant-scope";
import { addMember, seedWorld, type World } from "./consent-world-fixture";
import { failingDatabase } from "./failing-database-fixture";
import {
  grantName,
  inEveryTable,
  nameIds,
  storedGrants,
  storeGrant,
  storeGrantTokens,
} from "./grants-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const EVERY_GRANT = [
  "Anna Claude Alfa",
  "Anna Claude Beta",
  "Anna Cursor Alfa",
  "Anna Cursor Beta",
  "Basia Claude Alfa",
  "Basia Claude Beta",
  "Basia Cursor Alfa",
  "Basia Cursor Beta",
];

let world: World;
let claude: string;
let cursor: string;

async function deleteGrants(scope: Record<string, string | undefined>) {
  const { deleteGrants: run } =
    await import("@/features/mcp/services/delete-grants");
  return run(scope);
}

async function storeVerification(
  identifier: string,
  value: string,
): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier,
      value,
      expiresAt: new Date("2999-01-01T00:00:00.000Z"),
    },
  });
}

function storeWaitingCode(
  identifier: string,
  userId: string,
  clientId: string,
  organizationId: string,
): Promise<void> {
  return storeVerification(
    identifier,
    `{"type":"authorization_code","query":{"response_type":"code","client_id":"${clientId}"},"userId":"${userId}","sessionId":"session-1","referenceId":"${organizationId}"}`,
  );
}

beforeEach(async () => {
  world = await seedWorld();
  await addMember(world.betaId, world.basiaId, "member");
  claude = await registeredClientId();
  cursor = await registeredClientId();
  nameIds({
    Anna: world.annaId,
    Basia: world.basiaId,
    Alfa: world.alfaId,
    Beta: world.betaId,
    Claude: claude,
    Cursor: cursor,
  });
  for (const userId of [world.annaId, world.basiaId]) {
    for (const clientId of [claude, cursor]) {
      for (const organizationId of [world.alfaId, world.betaId]) {
        await storeGrant({ userId, clientId, organizationId });
      }
    }
  }
});

afterEach(() => {
  failingDatabase.model = null;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("deleting grants", () => {
  it.each<{
    scope: string;
    of: () => Record<string, string>;
    deleted: string[];
    left: string[];
  }>([
    {
      scope: "one user, app and organization",
      of: () => ({
        userId: world.annaId,
        clientId: claude,
        organizationId: world.alfaId,
      }),
      deleted: ["Anna Claude Alfa"],
      left: [
        "Anna Claude Beta",
        "Anna Cursor Alfa",
        "Anna Cursor Beta",
        "Basia Claude Alfa",
        "Basia Claude Beta",
        "Basia Cursor Alfa",
        "Basia Cursor Beta",
      ],
    },
    {
      scope: "one user in one organization",
      of: () => ({ userId: world.basiaId, organizationId: world.alfaId }),
      deleted: ["Basia Claude Alfa", "Basia Cursor Alfa"],
      left: [
        "Anna Claude Alfa",
        "Anna Claude Beta",
        "Anna Cursor Alfa",
        "Anna Cursor Beta",
        "Basia Claude Beta",
        "Basia Cursor Beta",
      ],
    },
    {
      scope: "one user",
      of: () => ({ userId: world.basiaId }),
      deleted: [
        "Basia Claude Alfa",
        "Basia Claude Beta",
        "Basia Cursor Alfa",
        "Basia Cursor Beta",
      ],
      left: [
        "Anna Claude Alfa",
        "Anna Claude Beta",
        "Anna Cursor Alfa",
        "Anna Cursor Beta",
      ],
    },
    {
      scope: "one organization",
      of: () => ({ organizationId: world.alfaId }),
      deleted: [
        "Anna Claude Alfa",
        "Anna Cursor Alfa",
        "Basia Claude Alfa",
        "Basia Cursor Alfa",
      ],
      left: [
        "Anna Claude Beta",
        "Anna Cursor Beta",
        "Basia Claude Beta",
        "Basia Cursor Beta",
      ],
    },
    {
      scope: "one app",
      of: () => ({ clientId: claude }),
      deleted: [
        "Anna Claude Alfa",
        "Anna Claude Beta",
        "Basia Claude Alfa",
        "Basia Claude Beta",
      ],
      left: [
        "Anna Cursor Alfa",
        "Anna Cursor Beta",
        "Basia Cursor Alfa",
        "Basia Cursor Beta",
      ],
    },
  ])(
    "of $scope empties every table for them and for nobody else",
    async ({ of, deleted, left }) => {
      const answer = await deleteGrants(of());

      expect(answer.map(grantName).sort()).toEqual(deleted);
      expect(await storedGrants()).toEqual(inEveryTable(left));
    },
  );

  it("also removes tokens whose consent is already gone, and reports no grant for them", async () => {
    const alone = await registeredClientId();
    const grant = {
      userId: world.annaId,
      clientId: alone,
      organizationId: world.alfaId,
    };
    await storeGrantTokens(grant);

    expect(await deleteGrants(grant)).toEqual([]);
    expect(await storedGrants()).toEqual(inEveryTable(EVERY_GRANT));
  });

  it("removes a consent without an organization with its user, and reports no grant for it", async () => {
    const alone = await registeredClientId();
    const consentsOf = (userId: string) =>
      prisma.oauthConsent.count({ where: { userId, clientId: alone } });
    for (const userId of [world.annaId, world.basiaId]) {
      await storeConsent({ userId, clientId: alone, organizationId: null });
    }

    await deleteGrants({
      userId: world.annaId,
      organizationId: world.alfaId,
    });
    expect(await consentsOf(world.annaId)).toBe(1);

    const deleted = await deleteGrants({ userId: world.annaId });

    expect(deleted.map(grantName).sort()).toEqual([
      "Anna Claude Beta",
      "Anna Cursor Beta",
    ]);
    expect(await consentsOf(world.annaId)).toBe(0);
    expect(await consentsOf(world.basiaId)).toBe(1);
  });

  it("reports no grant for a consent without a user", async () => {
    const now = new Date("2027-01-15T10:00:00.000Z");
    await prisma.oauthConsent.create({
      data: {
        clientId: await registeredClientId(),
        userId: null,
        referenceId: world.betaId,
        scopes: ["mcp:read"],
        createdAt: now,
        updatedAt: now,
      },
    });

    const deleted = await deleteGrants({ organizationId: world.betaId });

    expect(deleted.map(grantName).sort()).toEqual([
      "Anna Claude Beta",
      "Anna Cursor Beta",
      "Basia Claude Beta",
      "Basia Cursor Beta",
    ]);
    expect(
      await prisma.oauthConsent.count({
        where: { referenceId: world.betaId },
      }),
    ).toBe(0);
  });

  it.each<[string, () => Record<string, string>, string[]]>([
    [
      "one user, app and organization",
      () => ({
        userId: world.annaId,
        clientId: claude,
        organizationId: world.alfaId,
      }),
      ["anna-claude-beta", "anna-cursor-alfa", "basia-claude-alfa", "reset"],
    ],
    [
      "one user",
      () => ({ userId: world.annaId }),
      ["basia-claude-alfa", "reset"],
    ],
    [
      "one organization",
      () => ({ organizationId: world.alfaId }),
      ["anna-claude-beta", "reset"],
    ],
    ["one app", () => ({ clientId: claude }), ["anna-cursor-alfa", "reset"]],
  ])(
    "of %s ends only their waiting codes, and no other sign-in link",
    async (_scope, of, left) => {
      const { annaId, basiaId, alfaId, betaId } = world;
      await storeWaitingCode("anna-claude-alfa", annaId, claude, alfaId);
      await storeWaitingCode("anna-claude-beta", annaId, claude, betaId);
      await storeWaitingCode("anna-cursor-alfa", annaId, cursor, alfaId);
      await storeWaitingCode("basia-claude-alfa", basiaId, claude, alfaId);
      await storeVerification("reset", annaId);

      await deleteGrants(of());

      const rows = await prisma.verification.findMany({
        select: { identifier: true },
        orderBy: { identifier: "asc" },
      });
      expect(rows.map(({ identifier }) => identifier)).toEqual(left);
    },
  );

  it("keeps rows that only mention the user, the app and the organization", async () => {
    const { annaId, basiaId, alfaId, betaId } = world;
    const user = `"userId":"${annaId}"`;
    const app = `"client_id":"${claude}"`;
    const organization = `"referenceId":"${alfaId}"`;
    const code = '"type":"authorization_code"';
    for (const [identifier, value] of [
      ["1 matches", `{${code},"query":{${app}},${user},${organization}}`],
      [
        "2 of Basia",
        `{${code},"query":{${app},${user}},"userId":"${basiaId}",${organization}}`,
      ],
      [
        "3 of Cursor",
        `{${code},"query":{"client_id":"${cursor}","claims":{${app}}},${user},${organization}}`,
      ],
      [
        "4 in Beta",
        `{${code},"query":{${app},${organization}},${user},"referenceId":"${betaId}"}`,
      ],
      ["5 nowhere", `{${code},"query":{${app},${organization}},${user}}`],
      ["6 broken", `{${code},"query":{${app}},${user},${organization}`],
      [
        "7 without a user",
        `{${code},"query":{${app},${user}},${organization}}`,
      ],
      [
        "8 magic link",
        `{"type":"magic_link","query":{${app}},${user},${organization}}`,
      ],
      ["9 text", `${user} ${app} ${organization}`],
    ] as const) {
      await storeVerification(identifier, value);
    }

    await deleteGrants({
      userId: annaId,
      clientId: claude,
      organizationId: alfaId,
    });

    const rows = await prisma.verification.findMany({
      select: { identifier: true },
      orderBy: { identifier: "asc" },
    });
    expect(rows.map(({ identifier }) => identifier)).toEqual([
      "2 of Basia",
      "3 of Cursor",
      "4 in Beta",
      "5 nowhere",
      "6 broken",
      "7 without a user",
      "8 magic link",
      "9 text",
    ]);
  });

  it("reads only the codes that name the user, the app and the organization", async () => {
    const { annaId, basiaId, alfaId, betaId } = world;
    await storeWaitingCode("matches", annaId, claude, alfaId);
    await storeWaitingCode("of Basia", basiaId, claude, alfaId);
    await storeWaitingCode("of Cursor", annaId, cursor, alfaId);
    await storeWaitingCode("in Beta", annaId, claude, betaId);
    await storeVerification(
      "magic link",
      `{"type":"magic_link","query":{"client_id":"${claude}"},"userId":"${annaId}","referenceId":"${alfaId}"}`,
    );
    const { deletePendingCodes } =
      await import("@/features/mcp/services/pending-codes");
    const read: string[] = [];
    const watched = {
      verification: {
        findMany: async (query: Prisma.VerificationFindManyArgs) => {
          const rows = await prisma.verification.findMany(query);
          read.push(...rows.map(({ id }) => id));
          return rows;
        },
        deleteMany: () => undefined,
      },
    } as unknown as Parameters<typeof deletePendingCodes>[0];
    const idsOf = async (identifiers: string[]) =>
      (
        await prisma.verification.findMany({
          where: { identifier: { in: identifiers } },
          select: { id: true },
        })
      ).map(({ id }) => id);

    await deletePendingCodes(watched, {
      userId: annaId,
      clientId: claude,
      organizationId: alfaId,
    });
    expect(read).toEqual(await idsOf(["matches"]));

    read.length = 0;
    await deletePendingCodes(watched, { userId: annaId });
    expect(read.sort()).toEqual(
      (await idsOf(["matches", "of Cursor", "in Beta"])).sort(),
    );
  });

  it("counts as a use of the app that is disconnected and of no other", async () => {
    const before = new Date("2026-06-01T10:00:00.000Z");
    const unused = await registeredClientId();
    await prisma.oauthClient.updateMany({ data: { updatedAt: before } });

    await deleteGrants({ userId: world.annaId, clientId: claude });

    const apps = await prisma.oauthClient.findMany({
      select: { clientId: true, updatedAt: true },
    });
    const lastUseOf = (clientId: string) =>
      apps.find((app) => app.clientId === clientId)?.updatedAt?.getTime() ?? 0;
    expect(lastUseOf(claude)).toBeGreaterThan(before.getTime());
    expect(lastUseOf(cursor)).toBe(before.getTime());
    expect(lastUseOf(unused)).toBe(before.getTime());
  });

  it("works in a job of the same organization, and in a job of another one deletes nothing", async () => {
    const annaInAlfa = { userId: world.annaId, organizationId: world.alfaId };

    await expect(
      runInOrganizationScope(world.betaId, () => deleteGrants(annaInAlfa)),
    ).rejects.toThrow();
    expect(await storedGrants()).toEqual(inEveryTable(EVERY_GRANT));

    const deleted = await runInOrganizationScope(world.alfaId, () =>
      deleteGrants(annaInAlfa),
    );
    expect(deleted.map(grantName).sort()).toEqual([
      "Anna Claude Alfa",
      "Anna Cursor Alfa",
    ]);
  });

  it.each([
    ["no key", {}],
    [
      "only undefined values",
      { userId: undefined, clientId: undefined, organizationId: undefined },
    ],
  ])("refuses a scope with %s and deletes nothing", async (_label, scope) => {
    await expect(deleteGrants(scope)).rejects.toThrow();

    expect(await storedGrants()).toEqual(inEveryTable(EVERY_GRANT));
  });

  it.each([
    "OauthConsent",
    "OauthAccessToken",
    "OauthRefreshToken",
    "McpConnectSelection",
    "McpGrantActivity",
  ])("deletes nothing at all when %s cannot be deleted", async (model) => {
    failingDatabase.model = model;
    await expect(deleteGrants({ userId: world.annaId })).rejects.toThrow(
      "connection to db.internal.example refused",
    );
    failingDatabase.model = null;

    expect(await storedGrants()).toEqual(inEveryTable(EVERY_GRANT));
  });
});
