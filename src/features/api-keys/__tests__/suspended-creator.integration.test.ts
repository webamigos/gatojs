import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/api-keys/services/api-key-pepper", () => ({
  apiKeyPepper: () => "suspended-creator-pepper",
}));
vi.mock("@/features/api-keys/services/api-scopes", () => ({
  knownApiScopes: () => ["organization:read"],
}));

import { authenticateApiKey } from "@/features/api-keys/services/authenticate-api-key";
import {
  generateApiKey,
  hashApiKey,
} from "@/features/api-keys/services/api-key-secret";
import { prisma } from "@/shared/lib/prisma";
import {
  createOrganization,
  createUser,
  resetDatabase,
} from "@/test/integration/database";

let world: { u1: { id: string }; org1: { id: string } };

beforeEach(async () => {
  await resetDatabase();
  const u1 = await createUser({ email: "u1@org1.example" });
  const org1 = await createOrganization({
    name: "Org 1",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    members: [{ userId: u1.id, role: "member" }],
  });
  world = { u1, org1 };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("api key of a suspended creator", () => {
  it("still authenticates after the creator is banned", async () => {
    const { plaintext, displayPrefix } = generateApiKey();
    await prisma.apiKey.create({
      data: {
        organizationId: world.org1.id,
        createdById: world.u1.id,
        name: "u1 key",
        displayPrefix,
        hashedKey: hashApiKey(plaintext, "suspended-creator-pepper"),
        scopes: ["organization:read"],
      },
    });
    await prisma.user.update({
      where: { id: world.u1.id },
      data: { banned: true, banReason: "abuse", banExpires: null },
    });
    const request = new Request("http://localhost:3000/api/v1/organization", {
      headers: { authorization: `Bearer ${plaintext}` },
    });

    const result = await authenticateApiKey(request, "organization:read");

    expect(result).toMatchObject({
      ok: true,
      context: { organizationId: world.org1.id },
    });
  });
});
