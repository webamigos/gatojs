import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/gato.config", async () => {
  const { waitingConfig } =
    await import("../../../__tests__/waiting-access-fixture");
  return {
    default: { ...waitingConfig, security: { requestTenantGuard: "error" } },
  };
});
vi.mock("@/server-registry.generated", async () => {
  const { waitingRegistry } =
    await import("../../../__tests__/waiting-registry-fixture");
  return waitingRegistry();
});
vi.mock("@/modules.data.generated", async () => {
  const { waitingModules } =
    await import("../../../__tests__/waiting-access-fixture");
  return { modules: waitingModules.filter(({ key }) => key !== "workflows") };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock(
  "next-intl/server",
  async () =>
    (await import("../../../__tests__/waiting-session-fixture")).waitingIntl,
);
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
import { createInvoiceWorld } from "../../../__tests__/invoice-world-fixture";
import { probe } from "../../../__tests__/requests-module-fixture";
import { registerEverything } from "../../../__tests__/waiting-registry-fixture";
import { signInTo } from "../../../__tests__/waiting-session-fixture";
import { getWaitingQuery } from "../../../server";

beforeEach(() => {
  probe.reset();
  registerEverything();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the waiting list when the workflows module is turned off", () => {
  it("does not exist, also for an owner", async () => {
    const { ola } = await createInvoiceWorld();
    signInTo(ola);

    await expect(getWaitingQuery()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });
});
