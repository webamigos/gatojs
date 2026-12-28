import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/shared/lib/prisma";
import { withoutTenantScope } from "@/shared/lib/tenant-scope";
import { resetDatabase } from "@/test/integration/database";
import {
  ANNA,
  ANNA_ID,
  importFile,
  MAREK,
  MAREK_BLOCKED,
  MAREK_ID,
  ORG_A,
  peopleFile,
  seedPeopleWorld,
} from "../../../../scripts/__tests__/admin-import-users.fixture";
import { nameIds, storedGrants, storeGrant } from "./grants-fixture";

const CLIENT = "claude";

beforeEach(async () => {
  await resetDatabase();
  await withoutTenantScope("test: apps of an earlier test", () =>
    prisma.oauthClient.deleteMany(),
  );
  await seedPeopleWorld();
  await importFile(peopleFile(ANNA, MAREK));
  await prisma.oauthClient.create({
    data: { clientId: CLIENT, scopes: [], redirectUris: [] },
  });
  for (const userId of [ANNA_ID, MAREK_ID]) {
    await storeGrant({ userId, clientId: CLIENT, organizationId: ORG_A });
  }
  nameIds({
    Anna: ANNA_ID,
    Marek: MAREK_ID,
    Claude: CLIENT,
    Acme: ORG_A,
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a person with a connected app who is blocked by a file", () => {
  it("loses the connection, and other people keep theirs", async () => {
    expect(await storedGrants()).toMatchObject({
      consents: ["Anna Claude Acme", "Marek Claude Acme"],
      refreshTokens: ["Anna Claude Acme", "Marek Claude Acme"],
    });

    await importFile(peopleFile(ANNA, MAREK_BLOCKED));

    expect(await storedGrants()).toEqual({
      consents: ["Anna Claude Acme"],
      accessTokens: ["Anna Claude Acme"],
      refreshTokens: ["Anna Claude Acme"],
      selections: ["Anna Claude Acme"],
      activities: ["Anna Claude Acme"],
    });
  });

  it("keeps the connection in a dry run", async () => {
    await importFile(peopleFile(ANNA, MAREK_BLOCKED), { dryRun: true });

    expect(await storedGrants()).toMatchObject({
      consents: ["Anna Claude Acme", "Marek Claude Acme"],
      refreshTokens: ["Anna Claude Acme", "Marek Claude Acme"],
    });
  });
});
