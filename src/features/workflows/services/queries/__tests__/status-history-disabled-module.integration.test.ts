import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));
vi.mock("@/modules.data.generated", async (importOriginal) => {
  const { modules } =
    await importOriginal<typeof import("@/modules.data.generated")>();
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const { requestsModule } =
    await import("../../../__tests__/requests-module-fixture");
  const others = modules.filter(({ key }) => key !== "requests");
  return {
    modules: applyGatoConfig([...others, requestsModule], {
      modules: { requests: { enabled: false } },
    }),
  };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", async () => {
  const { serverIntl } =
    await import("../../../__tests__/request-intl-fixture");
  return serverIntl;
});
vi.mock("@/i18n/routing", () => ({
  redirect: ({ href }: { href: string }) => {
    throw new Error(`NEXT_REDIRECT ${href}`);
  },
}));
vi.mock("@/shared/lib/auth", async () => {
  const { probe } = await import("../../../__tests__/requests-module-fixture");
  return { auth: { api: { getSession: async () => probe.session } } };
});

import { prisma } from "@/shared/lib/prisma";
import { requestWorkflow } from "../../../__tests__/request-workflow-fixture";
import { signIn } from "../../../__tests__/requests-command-fixture";
import { probe } from "../../../__tests__/requests-module-fixture";
import {
  createWorld,
  type World,
} from "../../../__tests__/transition-world-fixture";
import { getStatusHistoryQuery } from "../../../server";

const RECORD_ID = "01a27925-0900-7000-8000-000000000001";

let world: World;

beforeEach(async () => {
  probe.reset();
  world = await createWorld();
  await prisma.statusChange.create({
    data: {
      organizationId: world.orgA,
      workflow: "requests.request",
      recordId: RECORD_ID,
      toStatus: "draft",
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the history of a record whose module is turned off", () => {
  it.each(["user", "superadmin"])(
    "does not exist, also for an owner with the global role %s",
    async (role) => {
      signIn(world.anna, world, { role });

      await expect(
        getStatusHistoryQuery(requestWorkflow, RECORD_ID),
      ).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
    },
  );
});
