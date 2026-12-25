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
vi.mock("@/shared/lib/prisma", async (importOriginal) => {
  const { withFailures } = await import("./failing-database-fixture");
  return withFailures(await importOriginal());
});

import { prisma } from "@/shared/lib/prisma";
import { BASIA, seedWorld, signedIn } from "./consent-world-fixture";
import { failingDatabase } from "./failing-database-fixture";
import {
  authorizePath,
  nextAddress,
  registeredClientId,
  storeConsent,
} from "./oauth-flow-fixture";

const REFUSED_SCOPE = "scope=mcp%3Aeverything";

let refusedPath: string;

beforeEach(async () => {
  const { basiaId, alfaId } = await seedWorld();
  const clientId = await registeredClientId();
  await storeConsent({ clientId, userId: basiaId, organizationId: alfaId });
  refusedPath = authorizePath(clientId).replace(
    /scope=[^&]*/,
    () => REFUSED_SCOPE,
  );
  expect(refusedPath).toContain(REFUSED_SCOPE);
});

afterEach(() => {
  failingDatabase.model = null;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("a refused request for an app the person allowed, when the consent cannot be read", () => {
  it.each<[string, Record<string, string>]>([
    ["a browser", {}],
    ["a caller that asks for JSON", { accept: "application/json" }],
  ])("sends %s to no address outside the app", async (_name, headers) => {
    const { browser } = await signedIn(BASIA);
    const usual = await nextAddress(await browser.get(refusedPath, headers));
    expect(usual?.origin).toBe("https://client.example");
    failingDatabase.model = "OauthConsent";

    const response = await browser.get(refusedPath, headers);

    const text = await response.clone().text();
    const address = await nextAddress(response);
    expect(address?.origin ?? "http://localhost:3000").toBe(
      "http://localhost:3000",
    );
    expect(decodeURIComponent(address?.href ?? "")).not.toContain(
      "client.example",
    );
    expect(text).not.toContain("client.example");
    expect(text).not.toContain("db.internal.example");
  });
});
