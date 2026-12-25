import { describe, expect, it, vi } from "vitest";

const { loaded } = vi.hoisted(() => ({ loaded: [] as string[] }));

vi.mock("@/env", () => {
  loaded.push("env");
  return { env: {} };
});
vi.mock("@/shared/lib/auth", () => {
  loaded.push("auth");
  return { auth: { options: {} } };
});

describe("the route file of the MCP endpoint", () => {
  it("reads neither the environment nor the auth setup, so next build can load it", async () => {
    const route = await import("@/app/api/mcp/route");

    expect(route).toMatchObject({
      runtime: "nodejs",
      dynamic: "force-dynamic",
    });
    expect(route.POST).toBeTypeOf("function");
    expect(loaded).toEqual([]);
  });
});
