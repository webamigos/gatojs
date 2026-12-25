import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const config = vi.hoisted(() => ({ modules: { mcp: { enabled: true } } }));

vi.hoisted(() => {
  process.env.MULTI_ORG = "true";
});

vi.mock("@/gato.config", async () => {
  const { optionalModulesOff } = await import("./optional-modules-fixture");
  return {
    default: {
      auth: { twoFactor: true },
      security: { requestTenantGuard: "error" },
      modules: {
        ...optionalModulesOff("jobs", "webhooks"),
        mcp: config.modules.mcp,
      },
    },
  };
});
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("next/headers", () => ({
  headers: async () =>
    (await import("./server-request-fixture")).serverRequest.headers,
}));
vi.mock("next-intl/server", async () => {
  const { serverIntl } = await import("./server-intl-fixture");
  return serverIntl({ locale: "en" });
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("sent to the sign-in page");
  },
}));

import { prisma } from "@/shared/lib/prisma";
import type { Visitor, World } from "./consent-world-fixture";
import {
  connectedClientIds,
  signIn,
  startApp,
  withSameCookies,
  type RunningApp,
} from "./module-switch-fixture";
import type { TokenAnswer } from "./oauth-flow-fixture";

const ANNA = "anna@example.com";
const CELINA = "celina@example.com";
const ROOT = "root@example.com";
const PASSWORD = "Password-123";
const NEW_PASSWORD = "New-password-456";
const CONNECTING = new Date("2027-01-15T09:57:00.000Z");
const CHANGING = new Date("2027-01-15T10:00:00.000Z");
const CODE_AT_CHANGING = "559145";
const COMING_BACK = new Date("2027-01-15T10:02:00.000Z");

interface Change {
  apply(app: RunningApp): Promise<void>;
  comeBack(app: RunningApp): Promise<Visitor>;
}

let app: RunningApp;
let world: World;
let celinaId: string;
let celina: Visitor;
let claude: string;
let cursor: string;
let inAlfa: TokenAnswer;
let inBeta: TokenAnswer;
let ofAnna: TokenAnswer;
let waitingCode: string;

async function resetPassword({ oauth }: RunningApp): Promise<void> {
  const requested = await oauth.send("/request-password-reset", {
    method: "POST",
    headers: { origin: oauth.ORIGIN },
    body: { email: CELINA, redirectTo: `${oauth.ORIGIN}/reset-password` },
  });
  expect(requested.status).toBe(200);
  const { identifier } = await prisma.verification.findFirstOrThrow({
    where: { identifier: { startsWith: "reset-password:" } },
    select: { identifier: true },
  });
  const reset = await oauth.send("/reset-password", {
    method: "POST",
    headers: { origin: oauth.ORIGIN },
    body: {
      newPassword: NEW_PASSWORD,
      token: identifier.slice("reset-password:".length),
    },
  });
  expect(reset.status).toBe(200);
}

async function changePassword(running: RunningApp): Promise<void> {
  celina = await withSameCookies(running, celina);
  const response = await celina.browser.post("/change-password", {
    currentPassword: PASSWORD,
    newPassword: NEW_PASSWORD,
    revokeOtherSessions: true,
  });
  expect(response.status).toBe(200);
}

async function turnSecondFactorOn(running: RunningApp): Promise<void> {
  celina = await withSameCookies(running, celina);
  const response = await celina.browser.post("/two-factor/verify-totp", {
    code: CODE_AT_CHANGING,
  });
  expect(response.status).toBe(200);
}

async function actAsAdministrator(running: RunningApp): Promise<void> {
  const root = await signIn(running, ROOT, PASSWORD);
  await running.connections.actIn(root, world.alfaId);
  running.request.serverRequest.headers = await root.requestHeaders();
}

async function suspend(running: RunningApp): Promise<void> {
  await actAsAdministrator(running);
  const { banUserCommand } =
    await import("@/features/users/services/commands/ban-user-command");
  expect(
    await banUserCommand({ userId: celinaId, reason: "a lost laptop" }),
  ).toMatchObject({ success: true });
}

async function endSuspension(running: RunningApp): Promise<void> {
  await actAsAdministrator(running);
  const { unbanUserCommand } =
    await import("@/features/users/services/commands/unban-user-command");
  expect(await unbanUserCommand({ userId: celinaId })).toMatchObject({
    success: true,
  });
}

async function asOwnerOfAlfa(
  running: RunningApp,
  path: string,
  body: Record<string, unknown>,
): Promise<void> {
  const anna = await signIn(running, ANNA, PASSWORD);
  const response = await anna.browser.post(path, {
    organizationId: world.alfaId,
    ...body,
  });
  expect(response.status).toBe(200);
}

const removeFromAlfa = (running: RunningApp) =>
  asOwnerOfAlfa(running, "/organization/remove-member", {
    memberIdOrEmail: CELINA,
  });

const deleteAlfa = (running: RunningApp) =>
  asOwnerOfAlfa(running, "/organization/delete", {});

async function resetSecondFactorAsAdmin(running: RunningApp): Promise<void> {
  await actAsAdministrator(running);
  const { resetTwoFactorCommand } =
    await import("@/features/users/services/commands/reset-two-factor-command");
  expect(await resetTwoFactorCommand({ userId: celinaId })).toMatchObject({
    success: true,
  });
}

async function resetSecondFactorFromTheServer(): Promise<void> {
  const { adminResetTwoFactor } =
    await import("../../../../scripts/lib/admin-reset-two-factor");
  await adminResetTwoFactor({
    email: CELINA,
    yes: true,
    confirm: async () => true,
  });
}

const signInAgain = (running: RunningApp) => signIn(running, CELINA, PASSWORD);

const CHANGES: [string, Change][] = [
  [
    "a password reset",
    {
      apply: resetPassword,
      comeBack: (running) => signIn(running, CELINA, NEW_PASSWORD),
    },
  ],
  [
    "a password changed with the old one",
    {
      apply: changePassword,
      comeBack: (running) => signIn(running, CELINA, NEW_PASSWORD),
    },
  ],
  [
    "two-factor sign-in turned on",
    {
      apply: turnSecondFactorOn,
      comeBack: (running) => withSameCookies(running, celina),
    },
  ],
  [
    "two-factor sign-in reset by an administrator",
    { apply: resetSecondFactorAsAdmin, comeBack: signInAgain },
  ],
  [
    "two-factor sign-in reset by the server script",
    { apply: resetSecondFactorFromTheServer, comeBack: signInAgain },
  ],
  [
    "a suspension that was lifted later",
    {
      apply: suspend,
      comeBack: async (running) => {
        await endSuspension(running);
        return signInAgain(running);
      },
    },
  ],
];

async function changeWhile(
  enabled: boolean,
  apply: Change["apply"],
): Promise<void> {
  if (!enabled) {
    app = await startApp(config, false);
    const { status } = await app.endpoint.callMcp({
      token: inAlfa.access_token,
    });
    expect(status).toBe(404);
  }
  vi.setSystemTime(CHANGING);
  await apply(app);
  if (!enabled) {
    app = await startApp(config, true);
  }
  vi.setSystemTime(COMING_BACK);
}

async function callStatus({ access_token }: TokenAnswer): Promise<number> {
  return (await app.endpoint.callMcp({ token: access_token })).status;
}

async function whoamiOrganization(tokens: TokenAnswer): Promise<unknown> {
  const { structuredContent } = await app.client.toolAnswer(
    tokens.access_token,
    "mcp_whoami",
  );
  return (structuredContent?.organization as { id: string } | undefined)?.id;
}

async function answerOf(response: Response): Promise<unknown> {
  const { error = "tokens" } = (await response.json()) as { error?: string };
  return [response.status, error];
}

async function refreshAnswer(tokens: TokenAnswer): Promise<unknown> {
  return answerOf(await app.oauth.refresh(claude, tokens.refresh_token));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(CONNECTING);
  app = await startApp(config, true);
  world = await app.endpoint.seedWorldOfTheEndpoint();
  ({ id: celinaId } = await app.factors.createPasswordUser({
    email: CELINA,
    password: PASSWORD,
    factor: "unconfirmed",
  }));
  await app.world.addMember(world.alfaId, celinaId, "member");
  await app.world.addMember(world.betaId, celinaId, "member");
  await app.world.addGlobalUser(ROOT, "admin", [world.alfaId]);
  claude = await app.oauth.registeredClientId();
  cursor = await app.oauth.registeredClientId();
  celina = await signIn(app, CELINA, PASSWORD);
  const anna = await signIn(app, ANNA, PASSWORD);
  const { connectApp, allowApp } = app.connections;
  inAlfa = await connectApp(celina, claude, world.alfaId);
  inBeta = await connectApp(celina, claude, world.betaId);
  ofAnna = await connectApp(anna, claude, world.alfaId);
  waitingCode = await allowApp(celina, cursor, world.alfaId);
  expect(await whoamiOrganization(inAlfa)).toBe(world.alfaId);
  expect(await whoamiOrganization(inBeta)).toBe(world.betaId);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await prisma.$disconnect();
  vi.unstubAllEnvs();
});

describe.each([
  ["off", false],
  ["on", true],
])("while the module is %s", (_state, enabled) => {
  it.each(CHANGES)(
    "%s ends every connection of that user in every organization, and of nobody else",
    async (_label, { apply, comeBack }) => {
      await changeWhile(enabled, apply);
      const back = await comeBack(app);
      const anna = await signIn(app, ANNA, PASSWORD);

      expect({
        callInAlfa: await callStatus(inAlfa),
        callInBeta: await callStatus(inBeta),
        refreshInAlfa: await refreshAnswer(inAlfa),
        refreshInBeta: await refreshAnswer(inBeta),
        waitingCode: await answerOf(
          await app.oauth.exchangeCode(cursor, waitingCode),
        ),
        listInAlfa: await connectedClientIds(app, back, world.alfaId),
        listInBeta: await connectedClientIds(app, back, world.betaId),
      }).toEqual({
        callInAlfa: 403,
        callInBeta: 403,
        refreshInAlfa: [400, "invalid_grant"],
        refreshInBeta: [400, "invalid_grant"],
        waitingCode: [400, "invalid_grant"],
        listInAlfa: [],
        listInBeta: [],
      });
      expect({
        organization: await whoamiOrganization(ofAnna),
        refresh: await refreshAnswer(ofAnna),
        list: await connectedClientIds(app, anna, world.alfaId),
      }).toEqual({
        organization: world.alfaId,
        refresh: [200, "tokens"],
        list: [claude],
      });
    },
  );

  it.each(CHANGES)(
    "after %s the same app can connect again, and its old tokens stay dead",
    async (_label, { apply, comeBack }) => {
      await changeWhile(enabled, apply);
      const back = await comeBack(app);
      expect(await connectedClientIds(app, back, world.alfaId)).toEqual([]);

      const again = await app.connections.connectApp(
        back,
        claude,
        world.alfaId,
      );

      expect({
        newOrganization: await whoamiOrganization(again),
        listInAlfa: await connectedClientIds(app, back, world.alfaId),
        listInBeta: await connectedClientIds(app, back, world.betaId),
        oldCall: await callStatus(inAlfa),
        oldRefresh: await refreshAnswer(inAlfa),
        newRefresh: await refreshAnswer(again),
      }).toEqual({
        newOrganization: world.alfaId,
        listInAlfa: [claude],
        listInBeta: [],
        oldCall: 403,
        oldRefresh: [400, "invalid_grant"],
        newRefresh: [200, "tokens"],
      });
    },
  );

  it("a member removed from an organization and added again has no old connection there, and keeps the other ones", async () => {
    await changeWhile(enabled, removeFromAlfa);
    await app.world.addMember(world.alfaId, celinaId, "member");
    const back = await signInAgain(app);

    expect({
      callInAlfa: await callStatus(inAlfa),
      refreshInAlfa: await refreshAnswer(inAlfa),
      waitingCode: await answerOf(
        await app.oauth.exchangeCode(cursor, waitingCode),
      ),
      listInAlfa: await connectedClientIds(app, back, world.alfaId),
      callInBeta: await callStatus(inBeta),
      refreshInBeta: await refreshAnswer(inBeta),
      listInBeta: await connectedClientIds(app, back, world.betaId),
      callOfAnna: await callStatus(ofAnna),
      refreshOfAnna: await refreshAnswer(ofAnna),
    }).toEqual({
      callInAlfa: 403,
      refreshInAlfa: [400, "invalid_grant"],
      waitingCode: [400, "invalid_grant"],
      listInAlfa: [],
      callInBeta: 200,
      refreshInBeta: [200, "tokens"],
      listInBeta: [claude],
      callOfAnna: 200,
      refreshOfAnna: [200, "tokens"],
    });
  });

  it("a member removed and added again can connect the same app, and its old tokens stay dead", async () => {
    await changeWhile(enabled, removeFromAlfa);
    await app.world.addMember(world.alfaId, celinaId, "member");
    const back = await signInAgain(app);
    expect(await connectedClientIds(app, back, world.alfaId)).toEqual([]);

    const again = await app.connections.connectApp(back, claude, world.alfaId);

    expect({
      newOrganization: await whoamiOrganization(again),
      oldCall: await callStatus(inAlfa),
      oldRefresh: await refreshAnswer(inAlfa),
      newRefresh: await refreshAnswer(again),
    }).toEqual({
      newOrganization: world.alfaId,
      oldCall: 403,
      oldRefresh: [400, "invalid_grant"],
      newRefresh: [200, "tokens"],
    });
  });

  it("a deleted organization leaves no connection behind, and those of the other one work", async () => {
    await changeWhile(enabled, deleteAlfa);
    const organizations = { select: { referenceId: true } } as const;

    expect({
      consents: await prisma.oauthConsent.findMany(organizations),
      refreshTokens: await prisma.oauthRefreshToken.findMany(organizations),
      waitingCodes: await app.oauth.storedCodes(),
      callsInAlfa: [await callStatus(inAlfa), await callStatus(ofAnna)],
      refreshInAlfa: await refreshAnswer(inAlfa),
      callInBeta: await callStatus(inBeta),
      refreshInBeta: await refreshAnswer(inBeta),
    }).toEqual({
      consents: [{ referenceId: world.betaId }],
      refreshTokens: [{ referenceId: world.betaId }],
      waitingCodes: 0,
      callsInAlfa: [403, 403],
      refreshInAlfa: [400, "invalid_grant"],
      callInBeta: 200,
      refreshInBeta: [200, "tokens"],
    });
  });
});
