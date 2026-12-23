import { afterEach, describe, expect, it, vi } from "vitest";

const { mockEnv } = vi.hoisted(() => ({
  mockEnv: { API_RATE_LIMIT_PER_MINUTE: 300 },
}));

vi.mock("@/env", () => ({ env: mockEnv }));
vi.mock("@/shared/lib/redis/client", () => ({
  getRedisClient: async () => null,
}));

afterEach(() => {
  mockEnv.API_RATE_LIMIT_PER_MINUTE = 300;
});

describe("defaultPolicy", () => {
  it("is named default and takes its limit from the environment at the time of the call", async () => {
    const { defaultPolicy } = await import("../api-limits");

    expect(defaultPolicy()).toEqual({ name: "default", max: 300 });
    mockEnv.API_RATE_LIMIT_PER_MINUTE = 7;
    expect(defaultPolicy()).toEqual({ name: "default", max: 7 });
  });
});
