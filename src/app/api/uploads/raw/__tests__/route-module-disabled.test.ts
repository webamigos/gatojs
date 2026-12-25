// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModuleDef } from "@/shared/lib/modules/define-module";

const { world } = await vi.hoisted(async () => ({
  world: (await import("./upload-world")).createUploadWorld(),
}));

vi.mock("@/env", () => ({ env: { MULTI_ORG: false } }));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock("next-intl/server", async () => {
  const { createIntlMock } =
    await import("@/shared/lib/commands/__tests__/intl-fixture");
  return createIntlMock(world.intl);
});
vi.mock("@/i18n/routing", () => ({
  redirect: vi.fn(() => {
    throw new Error("NEXT_REDIRECT");
  }),
}));
vi.mock("@/shared/lib/auth", () => ({
  auth: { api: { getSession: async () => world.session.value } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: world.prisma }));
vi.mock("@/shared/lib/audit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/audit")>()),
  trackAudit: async (entry: unknown) => {
    world.auditEntries.push(entry);
  },
}));
vi.mock("@/shared/lib/logger", () => ({ logger: world.logger }));
vi.mock("@/server-registry.generated", () => world.serverRegistry());
vi.mock("@/modules.client.generated", async () => {
  const { applyGatoConfig } = await import("@/shared/lib/modules/gato-config");
  const modules: ModuleDef[] = [
    { key: "dashboard", nav: [], routePrefixes: ["/dashboard"] },
    { key: "uploads", nav: [], routePrefixes: [] },
  ];
  return {
    authClientPlugins: [],
    clientModules: applyGatoConfig(modules, {
      modules: { uploads: { enabled: false } },
    }),
  };
});
vi.mock("@/modules.data.generated", async () => ({
  modules: (await import("@/modules.client.generated")).clientModules,
}));

import { useInMemoryStorage } from "@/features/storage/testing";
import { POST } from "../route";
import { PDF, rawRequest, trackedBody } from "./upload-requests";
import { NO_TRACES } from "./upload-world";

beforeEach(() => {
  world.open(useInMemoryStorage());
});

afterEach(() => {
  world.close();
});

describe("POST /api/uploads/raw with uploads disabled", () => {
  it.each([
    ["without a Content-Length and a session", null],
    ["with a valid Content-Length", "29"],
    ["with a Content-Length above every limit", "10737418240"],
  ])("answers 404 with an empty body %s", async (_, length) => {
    if (length === null) {
      world.signOut();
    }
    const body = trackedBody([PDF]);

    const response = await POST(
      rawRequest({ body: body.stream, headers: { "content-length": length } }),
    );

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(body.seen.bytes).toBe(0);
    expect(world.traces()).toEqual(NO_TRACES);
  });
});
