import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { modulesOfTheTestTools } = await import("./optional-modules-fixture");
  return {
    default: {
      security: { requestTenantGuard: "error" },
      modules: modulesOfTheTestTools(),
    },
  };
});
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("a call was redirected");
  },
}));
vi.mock("@/shared/lib/prisma", async (importOriginal) =>
  (await import("@/test/integration/query-scopes")).withSeenQueries(
    await importOriginal(),
  ),
);

import { getOrgContext } from "@/shared/lib/auth/org-context";
import { checkModuleAccess } from "@/shared/lib/auth/require-module-access";
import { checkPermission } from "@/shared/lib/auth/require-permission";
import { prisma } from "@/shared/lib/prisma";
import { seenQueries } from "@/test/integration/query-scopes";
import type { World } from "./consent-world-fixture";
import { GENERATIONS, listedNames, toolAnswer } from "./mcp-client-fixture";
import { seedWorldOfTheEndpoint } from "./mcp-route-fixture";
import { tokenFor } from "./mcp-token-fixture";
import { report, resetTools } from "./mcp-tools-fixture";
import { registeredClientId, storeConsent } from "./oauth-flow-fixture";

const ACCESS_MODELS = ["Member", "Organization", "User"];
const TOOLS_OF_AN_OWNER = [
  "account_list",
  "account_report",
  "dashboard_list",
  "mcp_whoami",
  "organizations_list-others",
];

let world: World;
let token: string;

// WHY: the checks before the run of the principal have no organization scope, so they stay out.
function accessReads(): string[] {
  return seenQueries
    .filter(({ organizationId }) => organizationId === world.alfaId)
    .map(({ query }) => query.split(".")[0] ?? "")
    .filter((model) => ACCESS_MODELS.includes(model))
    .sort();
}

beforeEach(async () => {
  resetTools();
  world = await seedWorldOfTheEndpoint();
  const anna = {
    userId: world.annaId,
    clientId: await registeredClientId(),
    organizationId: world.alfaId,
  };
  await storeConsent(anna);
  token = await tokenFor(anna);
  await listedNames(token);
  seenQueries.length = 0;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the access of the caller in one request", () => {
  it.each(GENERATIONS)(
    "is read once for the tools of many modules in the list of a client of %s",
    async (generation) => {
      expect(await listedNames(token, generation)).toEqual(TOOLS_OF_AN_OWNER);

      expect(accessReads()).toEqual(["Member", "Organization", "User"]);
    },
  );

  it.each(GENERATIONS)(
    "is not read again by the tool that a client of %s calls",
    async (generation) => {
      report.run = async () => {
        const [context, dashboard, others] = await Promise.all([
          getOrgContext(),
          checkModuleAccess("dashboard"),
          checkPermission("organizations.view-members"),
        ]);
        return {
          items: [],
          total: [dashboard, others].filter((allowed) => allowed !== null)
            .length,
          text: context.orgRole,
        };
      };

      const answer = await toolAnswer(
        token,
        "account_report",
        {},
        { generation },
      );

      expect(answer.structuredContent).toMatchObject({
        total: 2,
        text: "owner",
      });
      expect(accessReads()).toEqual(["Member", "Organization", "User"]);
    },
  );

  it("is read by each of two requests at the same time", async () => {
    await Promise.all([listedNames(token), listedNames(token)]);

    expect(accessReads()).toEqual([
      "Member",
      "Member",
      "Organization",
      "Organization",
      "User",
      "User",
    ]);
  });
});
