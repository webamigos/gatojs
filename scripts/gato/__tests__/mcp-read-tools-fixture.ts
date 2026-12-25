import { prisma } from "@/shared/lib/prisma";
import { seedWorldOfTheEndpoint } from "@/features/mcp/__tests__/mcp-route-fixture";
import type { World } from "@/features/mcp/__tests__/consent-world-fixture";
import {
  tokenFor,
  type Holder,
} from "@/features/mcp/__tests__/mcp-token-fixture";
import {
  registeredClientId,
  storeConsent,
} from "@/features/mcp/__tests__/oauth-flow-fixture";

export interface ReadToolsWorld extends World {
  annaInAlfa: string;
  annaInBeta: string;
  basiaInAlfa: string;
}

async function connected(holder: Holder): Promise<string> {
  await storeConsent(holder);
  return tokenFor(holder);
}

export async function seedReadToolsWorld(): Promise<ReadToolsWorld> {
  const world = await seedWorldOfTheEndpoint();
  const clientId = await registeredClientId();
  const { annaId, basiaId, alfaId, betaId } = world;
  return {
    ...world,
    annaInAlfa: await connected({
      userId: annaId,
      clientId,
      organizationId: alfaId,
    }),
    annaInBeta: await connected({
      userId: annaId,
      clientId,
      organizationId: betaId,
    }),
    basiaInAlfa: await connected({
      userId: basiaId,
      clientId,
      organizationId: alfaId,
    }),
  };
}

export async function storeFiles(
  organizationId: string,
  names: readonly string[],
): Promise<void> {
  await prisma.upload.createMany({
    data: names.map((fileName, index) => ({
      organizationId,
      fileName,
      purpose: "editor-image",
      key: `secret-key/${organizationId}/${index}`,
      mimeType: "image/png",
      size: 1234,
      visibility: "ORGANIZATION" as const,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, index)),
    })),
  });
}
