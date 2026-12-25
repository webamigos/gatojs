import { inspect } from "node:util";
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
import { captureLogs, type LogCapture } from "@/test/logs";
import { connectApp } from "./connected-app-fixture";
import { ANNA, seedWorld, signedIn, type World } from "./consent-world-fixture";
import { allowDeletes, failDeletesFrom } from "./delete-triggers-fixture";
import type { Grant } from "./grants-fixture";
import {
  refresh,
  registeredClientId,
  type TokenAnswer,
} from "./oauth-flow-fixture";

const NOW = new Date("2027-01-15T10:00:00.000Z");
const JUST_BEFORE_NOW = new Date("2027-01-15T09:59:59.999Z");
const JUST_AFTER_NOW = new Date("2027-01-15T10:00:00.001Z");
const LONG_AGO = new Date("2026-06-01T10:00:00.000Z");
const FAR_AWAY = new Date("2999-01-01T00:00:00.000Z");
const REFUSED = {
  error: "invalid_grant",
  error_description: "invalid refresh token",
};

interface StoredToken extends Omit<Grant, "organizationId"> {
  organizationId: string | null;
  expiresAt: Date;
  revoked?: Date;
}

let world: World;
let clientId: string;
let otherClientId: string;
let connected: TokenAnswer;
let logs: LogCapture | undefined;

function annas(expiresAt: Date, other: Partial<StoredToken> = {}): StoredToken {
  return {
    userId: world.annaId,
    clientId,
    organizationId: world.alfaId,
    expiresAt,
    ...other,
  };
}

async function store(rows: Record<string, StoredToken>): Promise<void> {
  await prisma.oauthRefreshToken.createMany({
    data: Object.entries(rows).map(
      ([label, { organizationId, ...stored }]) => ({
        ...stored,
        token: `stored: ${label}`,
        referenceId: organizationId,
        scopes: ["mcp:read", "offline_access"],
        createdAt: LONG_AGO,
      }),
    ),
  });
}

async function leftRows(): Promise<string[]> {
  const rows = await prisma.oauthRefreshToken.findMany({
    where: { token: { startsWith: "stored: " } },
    select: { token: true },
  });
  return rows.map(({ token }) => token.slice("stored: ".length)).sort();
}

async function expireConnectedToken(): Promise<void> {
  await prisma.oauthRefreshToken.updateMany({
    data: { expiresAt: JUST_BEFORE_NOW },
  });
}

async function expectRefused(response: Response): Promise<void> {
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual(REFUSED);
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await allowDeletes();
  world = await seedWorld();
  clientId = await registeredClientId();
  otherClientId = await registeredClientId();
  connected = await connectApp(await signedIn(ANNA), clientId, world.alfaId);
});

afterEach(async () => {
  logs?.restore();
  logs = undefined;
  vi.useRealTimers();
  await allowDeletes();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a refresh that succeeds", () => {
  it("gives new tokens that work again and removes the expired rows of its connection, revoked or not", async () => {
    await store({
      expired: annas(LONG_AGO),
      "expired and revoked": annas(LONG_AGO, { revoked: LONG_AGO }),
    });

    const response = await refresh(clientId, connected.refresh_token);

    expect(response.status).toBe(200);
    expect(await leftRows()).toEqual([]);
    const { refresh_token: next } = (await response.json()) as TokenAnswer;
    expect(next).not.toBe(connected.refresh_token);
    expect((await refresh(clientId, next)).status).toBe(200);
  });

  it("removes a row that expired a millisecond ago and keeps one that expires now or later", async () => {
    await store({
      "a millisecond ago": annas(JUST_BEFORE_NOW),
      now: annas(NOW),
      "in a millisecond": annas(JUST_AFTER_NOW),
    });

    expect((await refresh(clientId, connected.refresh_token)).status).toBe(200);

    expect(await leftRows()).toEqual(["in a millisecond", "now"]);
  });

  it("keeps the revoked rows that are not expired, also the one it has just used", async () => {
    await store({ revoked: annas(FAR_AWAY, { revoked: LONG_AGO }) });

    expect((await refresh(clientId, connected.refresh_token)).status).toBe(200);

    expect(await leftRows()).toEqual(["revoked"]);
    expect(
      await prisma.oauthRefreshToken.count({
        where: { NOT: { revoked: null } },
      }),
    ).toBe(2);
  });

  it("keeps the expired rows of another user, app or organization", async () => {
    await store({
      own: annas(LONG_AGO),
      "another user": annas(LONG_AGO, { userId: world.basiaId }),
      "another app": annas(LONG_AGO, { clientId: otherClientId }),
      "another organization": annas(LONG_AGO, {
        organizationId: world.betaId,
      }),
      "no organization": annas(LONG_AGO, { organizationId: null }),
    });

    expect((await refresh(clientId, connected.refresh_token)).status).toBe(200);

    expect(await leftRows()).toEqual([
      "another app",
      "another organization",
      "another user",
      "no organization",
    ]);
  });
});

describe("a cleanup of expired rows that fails", () => {
  it("lets the refresh succeed and leaves one warning without a token", async () => {
    await store({ expired: annas(LONG_AGO) });
    await failDeletesFrom("oauth_refresh_tokens");
    logs = captureLogs();

    const response = await refresh(clientId, connected.refresh_token);

    expect(response.status).toBe(200);
    const answer = (await response.json()) as TokenAnswer;
    expect(await leftRows()).toEqual(["expired"]);
    const lines = logs.records.filter(({ level }) =>
      ["warn", "error"].includes(level),
    );
    expect(lines.map(({ level, message }) => [level, message])).toEqual([
      ["warn", "[MCP] Expired refresh tokens were not deleted"],
    ]);
    const written = inspect(logs.records, { depth: 20 });
    for (const secret of [
      "stored: expired",
      connected.refresh_token,
      answer.refresh_token,
      answer.access_token,
      world.annaId,
    ]) {
      expect(written).not.toContain(secret);
    }
    expect((await refresh(clientId, answer.refresh_token)).status).toBe(200);
  });
});

describe("a refresh that is refused", () => {
  it("because its token expired is an invalid grant and removes the expired rows", async () => {
    await store({
      expired: annas(LONG_AGO),
      "another organization": annas(LONG_AGO, {
        organizationId: world.betaId,
      }),
    });
    await expireConnectedToken();

    await expectRefused(await refresh(clientId, connected.refresh_token));

    expect(await leftRows()).toEqual(["another organization"]);
    expect(await prisma.oauthRefreshToken.count()).toBe(1);
    await expectRefused(await refresh(clientId, connected.refresh_token));
  });

  it("because the connection ended removes the expired rows", async () => {
    await store({ expired: annas(LONG_AGO), current: annas(FAR_AWAY) });
    await prisma.oauthConsent.deleteMany();

    await expectRefused(await refresh(clientId, connected.refresh_token));

    expect(await leftRows()).toEqual(["current"]);
  });

  it("because another app sent the token removes nothing of that app", async () => {
    await store({
      "the app that sent it": annas(LONG_AGO, { clientId: otherClientId }),
      "the app of the token": annas(LONG_AGO),
    });

    await expectRefused(await refresh(otherClientId, connected.refresh_token));

    expect(await leftRows()).toEqual(["the app that sent it"]);
  });

  it("because its token has no organization removes no row of an organization", async () => {
    await store({
      expired: annas(LONG_AGO),
      "no organization": annas(LONG_AGO, { organizationId: null }),
    });
    await prisma.oauthRefreshToken.updateMany({
      where: { NOT: { token: { startsWith: "stored: " } } },
      data: { referenceId: null },
    });

    await expectRefused(await refresh(clientId, connected.refresh_token));

    expect(await leftRows()).toEqual(["expired"]);
  });

  it("because its token is unknown removes nothing", async () => {
    await store({
      expired: annas(LONG_AGO),
      "no organization": annas(LONG_AGO, { organizationId: null }),
    });

    await expectRefused(
      await refresh(clientId, "qWcVbNmAsDfGhJkLpOiUyTrEwQzXcVbN"),
    );

    expect(await leftRows()).toEqual(["expired", "no organization"]);
  });
});
