import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  vi.stubEnv("REDIS_URL", "");
});

vi.mock("@/gato.config", () => ({
  default: { security: { requestTenantGuard: "error" } },
}));

vi.mock("@/server-registry.generated", async () => ({
  ...(await import("@/test/message-registry")).messageRegistry(),
  signupFieldDefinitions: [],
  signupHandlers: [],
  moduleMailTransports: [],
  mailTransportDescriptors: [],
  moduleJobs: [],
  moduleSchedules: [],
  jobRuntimes: [],
  gatoConfig: {},
  moduleEvents: [],
  moduleCommandHooks: [],
  env: (await import("@gatojs/env")).createEnv([]),
  authPlugins: [],
  auditSinks: [],
  moduleSubscribers: [],
}));

import { GET } from "@/app/api/auth/[...all]/route";
import { auth } from "@/shared/lib/auth";
import { prisma } from "@/shared/lib/prisma";

beforeAll(async () => {
  vi.unstubAllEnvs();
  (await auth.$context).rateLimit.enabled = true;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("the verify path with magic link turned off and the limiter on", () => {
  it("answers 404 without a redirect", async () => {
    const response = await GET(
      new Request(
        "http://localhost:3000/api/auth/magic-link/verify?token=x&errorCallbackURL=%2Fen%2Fsign-in%3Fmethod%3Dmagic-link",
        { headers: { "x-forwarded-for": "198.51.100.31" } },
      ),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
  });
});
