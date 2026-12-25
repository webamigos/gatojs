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

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";
import { openAuthBrowser } from "@/test/integration/auth-browser";
import { createOrganization, resetDatabase } from "@/test/integration/database";
import { createPasswordUser } from "@/test/integration/two-factor-user";
import { captureLogs, type LogCapture } from "@/test/logs";
import {
  authorizePath,
  clearOauthTables,
  codeOf,
  CODE_VERIFIER,
  exchangeCode,
  PASSWORD,
  refresh,
  register,
  storeConsent,
  type TokenAnswer,
} from "./oauth-flow-fixture";

const ANNA = "anna@example.com";
const WRONG_VERIFIER = "w".repeat(43);

let logs: LogCapture | undefined;
let printed: string[];

beforeEach(async () => {
  await resetDatabase();
  await clearOauthTables();
  logs = captureLogs({ level: "debug" });
  printed = [];
  for (const method of ["error", "warn", "log", "info", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      printed.push(inspect(parts, { depth: 10 }));
    });
  }
});

afterEach(() => {
  logs?.restore();
  vi.restoreAllMocks();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("codes, tokens and client secrets", () => {
  it("are in no log line and in no refusal", async () => {
    const { id: userId } = await createPasswordUser({
      email: ANNA,
      password: PASSWORD,
      factor: "none",
    });
    const { id: organizationId } = await createOrganization({
      name: "Alfa",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      members: [{ userId, role: "owner" }],
    });
    const registered = await register({
      token_endpoint_auth_method: "client_secret_post",
    });
    const { client_id: clientId, client_secret: clientSecret } =
      (await registered.json()) as { client_id: string; client_secret: string };
    expect(registered.status).toBe(201);
    await storeConsent({ clientId, userId, organizationId });
    const browser = openAuthBrowser(auth.handler);
    await browser.post("/sign-in/email", { email: ANNA, password: PASSWORD });
    const code =
      (await codeOf(await browser.get(authorizePath(clientId)))) ?? "";
    expect(code).toHaveLength(32);

    const wrongVerifier = await exchangeCode(clientId, code, {
      client_secret: clientSecret,
      code_verifier: WRONG_VERIFIER,
    });
    const wrongSecret = await exchangeCode(clientId, code, {
      client_secret: `${clientSecret}x`,
    });
    const accepted = await exchangeCode(clientId, code, {
      client_secret: clientSecret,
    });
    expect(accepted.status).toBe(200);
    const tokens = (await accepted.json()) as TokenAnswer;
    const withoutSecret = await refresh(clientId, tokens.refresh_token);
    const reusedCode = await exchangeCode(clientId, code, {
      client_secret: clientSecret,
    });

    const refusals = [wrongVerifier, wrongSecret, withoutSecret, reusedCode];
    expect(refusals.map(({ status }) => status)).toEqual([400, 400, 400, 400]);
    const answers = await Promise.all(
      refusals.map((response) => response.text()),
    );
    expect(
      answers.map((answer) => (JSON.parse(answer) as { error: string }).error),
    ).toEqual([
      "invalid_grant",
      "invalid_client",
      "invalid_client",
      "invalid_grant",
    ]);
    const visible = [
      ...printed,
      inspect(logs?.records, { depth: 10 }),
      ...answers,
    ].join("\n");
    for (const secret of [
      clientSecret,
      code,
      CODE_VERIFIER,
      WRONG_VERIFIER,
      tokens.access_token,
      tokens.refresh_token,
      PASSWORD,
    ]) {
      expect(visible).not.toContain(secret);
    }
  });
});
