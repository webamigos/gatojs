import { createHash } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: optionalModulesOff("jobs", "webhooks"),
    },
  };
});
vi.mock("next/headers", async () => {
  const { nextHeaders } = await import("./server-request-fixture");
  return nextHeaders;
});
vi.mock("next-intl/server", async () => {
  const { nextIntlServer } = await import("./server-request-fixture");
  return nextIntlServer;
});

import { prisma } from "@/shared/lib/prisma";
import { refuseEndedCredential } from "../services/token-request-check";
import { allowApp } from "./connected-app-fixture";
import { ANNA, seedWorld, signedIn, type World } from "./consent-world-fixture";
import type { Grant } from "./grants-fixture";
import { exchangeCode, registeredClientId, rowsOf } from "./oauth-flow-fixture";

const CONSENT_AT = new Date("2027-01-15T10:00:00.900Z");
const SAME_SECOND = new Date("2027-01-15T10:00:00.000Z");
const MILLISECOND_BEFORE_THE_SECOND = new Date("2027-01-15T09:59:59.999Z");
const HOUR_LATER = new Date("2027-01-15T11:00:00.000Z");
const MILLISECOND_BEFORE_THE_HOUR = new Date("2027-01-15T10:59:59.999Z");
const HOUR_BEFORE = new Date("2027-01-15T09:00:00.000Z");
const FAR_AWAY = new Date("2999-01-01T00:00:00.000Z");

const PRESENTED = "presented-credential";

interface Issued extends Omit<Grant, "organizationId"> {
  organizationId: string | null;
}

interface CredentialKind {
  description: string;
  store(issued: Issued, createdAt: Date, credential?: string): Promise<void>;
  present(credential?: string): Promise<void>;
}

let world: World;
let clientId: string;
let otherClientId: string;
let annas: Grant;

function hashed(credential: string): string {
  return createHash("sha256").update(credential).digest("base64url");
}

async function storeConsentAt(
  { userId, clientId: app, organizationId }: Issued,
  createdAt: Date,
): Promise<void> {
  await prisma.oauthConsent.create({
    data: {
      userId,
      clientId: app,
      referenceId: organizationId,
      scopes: ["mcp:read"],
      createdAt,
      updatedAt: createdAt,
    },
  });
}

async function storeCodeRow(
  value: string,
  createdAt: Date | null,
  credential = PRESENTED,
): Promise<void> {
  await prisma.verification.create({
    data: {
      identifier: hashed(credential),
      value,
      createdAt,
      expiresAt: FAR_AWAY,
    },
  });
}

function codeValue({ userId, clientId: app, organizationId }: Issued): string {
  return JSON.stringify({
    type: "authorization_code",
    query: { response_type: "code", client_id: app },
    userId,
    sessionId: "session-1",
    ...(organizationId === null ? {} : { referenceId: organizationId }),
  });
}

const REFRESH_TOKEN: CredentialKind = {
  description: "invalid refresh token",
  async store(
    { userId, clientId: app, organizationId },
    createdAt,
    credential = PRESENTED,
  ) {
    await prisma.oauthRefreshToken.create({
      data: {
        token: hashed(credential),
        userId,
        clientId: app,
        referenceId: organizationId,
        scopes: ["mcp:read"],
        createdAt,
        expiresAt: FAR_AWAY,
      },
    });
  },
  present: (credential = PRESENTED) =>
    refuseEndedCredential({
      grant_type: "refresh_token",
      refresh_token: credential,
    }),
};

const CODE: CredentialKind = {
  description: "invalid code",
  store: (issued, createdAt, credential) =>
    storeCodeRow(codeValue(issued), createdAt, credential),
  present: (credential = PRESENTED) =>
    refuseEndedCredential({
      grant_type: "authorization_code",
      code: credential,
    }),
};

async function storeRefreshTokenUntil(expiresAt: Date): Promise<void> {
  await REFRESH_TOKEN.store(annas, SAME_SECOND);
  await prisma.oauthRefreshToken.updateMany({ data: { expiresAt } });
}

async function expectRefused(
  answer: Promise<void>,
  description: string,
): Promise<void> {
  await expect(answer).rejects.toMatchObject({
    statusCode: 400,
    body: { error: "invalid_grant", error_description: description },
  });
}

beforeEach(async () => {
  world = await seedWorld();
  clientId = await registeredClientId();
  otherClientId = await registeredClientId();
  annas = {
    userId: world.annaId,
    clientId,
    organizationId: world.alfaId,
  };
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe.each([
  ["a refresh token", REFRESH_TOKEN],
  ["a code", CODE],
])("%s", (_kind, { description, store, present }) => {
  it.each([
    ["later than the consent", HOUR_LATER],
    ["in the very second of the consent", SAME_SECOND],
  ])("issued %s is not refused", async (_label, createdAt) => {
    await storeConsentAt(annas, CONSENT_AT);
    await store(annas, createdAt);

    await expect(present()).resolves.toBeUndefined();
  });

  it.each([
    ["an hour before the consent", HOUR_BEFORE],
    ["just before the second of the consent", MILLISECOND_BEFORE_THE_SECOND],
  ])("issued %s is an invalid grant", async (_label, createdAt) => {
    await storeConsentAt(annas, CONSENT_AT);
    await store(annas, createdAt);

    await expectRefused(present(), description);
  });

  it.each<[string, () => Partial<Grant>]>([
    ["user", () => ({ userId: world.basiaId })],
    ["app", () => ({ clientId: otherClientId })],
    ["organization", () => ({ organizationId: world.betaId })],
  ])(
    "is an invalid grant when only a consent of another %s is left",
    async (_label, other) => {
      await storeConsentAt({ ...annas, ...other() }, CONSENT_AT);
      await store(annas, HOUR_LATER);

      await expectRefused(present(), description);
    },
  );

  it("without an organization is an invalid grant, also with a consent without one", async () => {
    const nowhere = { ...annas, organizationId: null };
    await storeConsentAt(nowhere, CONSENT_AT);
    await storeConsentAt(annas, CONSENT_AT);
    await store(nowhere, HOUR_LATER);

    await expectRefused(present(), description);
  });

  it("is judged by its own row, whatever other ones are stored", async () => {
    await storeConsentAt(annas, CONSENT_AT);
    await store(annas, HOUR_BEFORE, "ended-1");
    await store(annas, HOUR_LATER, "current");
    await store(annas, HOUR_BEFORE, "ended-2");

    await expect(present("current")).resolves.toBeUndefined();
    await expectRefused(present("ended-1"), description);
    await expectRefused(present("ended-2"), description);
  });
});

describe("a refresh token of the current consent", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: HOUR_LATER });
    await storeConsentAt(annas, CONSENT_AT);
  });

  it("is not refused at the very instant it expires", async () => {
    await storeRefreshTokenUntil(HOUR_LATER);

    await expect(REFRESH_TOKEN.present()).resolves.toBeUndefined();
  });

  it("is an invalid grant a millisecond after it expired", async () => {
    await storeRefreshTokenUntil(MILLISECOND_BEFORE_THE_HOUR);

    await expectRefused(REFRESH_TOKEN.present(), "invalid refresh token");
  });
});

describe("a code the check cannot judge", () => {
  it("without a creation time is an invalid grant", async () => {
    await storeConsentAt(annas, CONSENT_AT);
    await storeCodeRow(codeValue(annas), null);

    await expectRefused(CODE.present(), "invalid code");
  });

  it.each([
    ["nothing", null],
    ["a value that is not JSON", "user-1"],
    ["a value of another feature", '{"email":"anna@example.com"}'],
  ])("is left to the library when %s is stored", async (_label, value) => {
    if (value !== null) {
      await storeCodeRow(value, HOUR_LATER);
    }

    await expect(CODE.present()).resolves.toBeUndefined();
  });

  it.each([
    ["a number", 5],
    ["a list", [PRESENTED]],
    ["nothing", undefined],
    ["null", null],
  ])("is left to the library when it is %s", async (_label, code) => {
    await expect(
      refuseEndedCredential({ grant_type: "authorization_code", code }),
    ).resolves.toBeUndefined();
  });
});

describe("a token request of another kind", () => {
  it("ignores a credential that its grant type does not use", async () => {
    await storeConsentAt(annas, CONSENT_AT);
    await CODE.store(annas, HOUR_BEFORE, "ended-code");
    await CODE.store(annas, HOUR_LATER, "current-code");
    await REFRESH_TOKEN.store(annas, HOUR_LATER, "current-token");

    for (const body of [
      {
        grant_type: "client_credentials",
        code: "ended-code",
        refresh_token: "never-issued",
      },
      {
        grant_type: "refresh_token",
        refresh_token: "current-token",
        code: "ended-code",
      },
      {
        grant_type: "authorization_code",
        code: "current-code",
        refresh_token: "never-issued",
      },
    ]) {
      await expect(refuseEndedCredential(body)).resolves.toBeUndefined();
    }
  });

  it.each([undefined, null, {}])("passes with the body %j", async (body) => {
    await expect(refuseEndedCredential(body)).resolves.toBeUndefined();
  });
});

describe("the token endpoint", () => {
  it("gives no token for a stored code from before the current consent", async () => {
    const code = await allowApp(await signedIn(ANNA), clientId, world.alfaId);
    await prisma.oauthConsent.updateMany({
      data: { createdAt: new Date(Date.now() + 60_000) },
    });

    const response = await exchangeCode(clientId, code);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "invalid_grant",
      error_description: "invalid code",
    });
    expect(await rowsOf("oauthRefreshToken")).toEqual([]);
  });
});
