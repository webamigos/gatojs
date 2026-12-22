import { fc, test } from "@fast-check/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { dataKeys } = vi.hoisted(() => ({
  dataKeys: new Map<string, { wrappedKey: string }>(),
}));

vi.mock("@/env", () => ({
  env: {
    ENCRYPTION_PROVIDER: "local",
    ENCRYPTION_MASTER_KEY:
      "c0c1c2c3c4c5c6c7c8c9cacbcccdcecfd0d1d2d3d4d5d6d7d8d9dadbdcdddedf",
  },
}));
vi.mock("@/shared/lib/prisma", () => ({
  prisma: {
    organizationDataKey: {
      findUnique: async ({ where }: { where: { organizationId: string } }) =>
        dataKeys.get(where.organizationId) ?? null,
      upsert: async ({
        create,
      }: {
        create: { organizationId: string; wrappedKey: string };
      }) => {
        const row = { wrappedKey: create.wrappedKey };
        dataKeys.set(create.organizationId, row);
        return row;
      },
    },
  },
}));

import { openSecrets, sealSecret } from "../endpoint-secret";

const NEW_SECRET = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const OLD_SECRET = "whsec_AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE=";
const EXPIRES_AT = new Date("2026-12-20T10:00:00.000Z");

async function rotatedEndpoint() {
  return {
    organizationId: "org-1",
    secretCiphertext: await sealSecret("org-1", NEW_SECRET),
    previousSecretCiphertext: await sealSecret("org-1", OLD_SECRET),
    previousSecretExpiresAt: EXPIRES_AT,
  };
}

beforeEach(() => {
  dataKeys.clear();
});

describe("sealSecret", () => {
  it("returns a text that contains neither the secret nor its key part", async () => {
    const sealed = await sealSecret("org-1", NEW_SECRET);

    expect(sealed).not.toContain("whsec_");
    expect(sealed).not.toContain("MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw");
    expect(Buffer.from(sealed, "base64").toString("latin1")).not.toContain(
      "whsec_",
    );
  });

  it("cannot be opened for another organization", async () => {
    const secretCiphertext = await sealSecret("org-1", NEW_SECRET);
    await sealSecret("org-2", OLD_SECRET);

    await expect(
      openSecrets(
        {
          organizationId: "org-2",
          secretCiphertext,
          previousSecretCiphertext: null,
          previousSecretExpiresAt: null,
        },
        new Date("2026-12-19T12:00:00.000Z"),
      ),
    ).rejects.toThrow();
  });

  test.prop([fc.uint8Array({ minLength: 32, maxLength: 32 })], { numRuns: 25 })(
    "opens back to the same secret",
    async (key) => {
      const secret = `whsec_${Buffer.from(key).toString("base64")}`;
      const endpoint = {
        organizationId: "org-1",
        secretCiphertext: await sealSecret("org-1", secret),
        previousSecretCiphertext: null,
        previousSecretExpiresAt: null,
      };

      expect(
        await openSecrets(endpoint, new Date("2026-12-19T12:00:00.000Z")),
      ).toEqual([secret]);
    },
  );
});

describe("openSecrets", () => {
  it.each([
    ["2026-12-19T12:00:00.000Z", [NEW_SECRET, OLD_SECRET]],
    ["2026-12-20T09:59:59.999Z", [NEW_SECRET, OLD_SECRET]],
    ["2026-12-20T10:00:00.000Z", [NEW_SECRET]],
    ["2026-12-20T10:00:01.000Z", [NEW_SECRET]],
  ])("at %s returns %j", async (now, secrets) => {
    expect(await openSecrets(await rotatedEndpoint(), new Date(now))).toEqual(
      secrets,
    );
  });

  it("returns only the current secret when an expiry has no previous secret", async () => {
    const endpoint = {
      ...(await rotatedEndpoint()),
      previousSecretCiphertext: null,
    };

    expect(
      await openSecrets(endpoint, new Date("2026-12-19T12:00:00.000Z")),
    ).toEqual([NEW_SECRET]);
  });

  it("does not need a readable previous secret after it expired", async () => {
    const endpoint = {
      ...(await rotatedEndpoint()),
      previousSecretCiphertext: "damaged",
    };

    expect(
      await openSecrets(endpoint, new Date("2026-12-20T10:00:01.000Z")),
    ).toEqual([NEW_SECRET]);
  });
});
