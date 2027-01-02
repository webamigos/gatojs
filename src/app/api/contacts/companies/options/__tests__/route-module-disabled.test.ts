import { describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/gato.config", async () => {
  const { configWithModuleDisabled } = await import("@/test/disabled-module");
  return configWithModuleDisabled("contacts");
});
vi.mock("@/shared/lib/auth", () => ({
  auth: { options: {}, api: { getSession } },
}));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-intl/server", () => ({ getLocale: async () => "en" }));
vi.mock("@/i18n/routing", () => ({
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

import { GET, runtime } from "../route";

describe("GET /api/contacts/companies/options with contacts turned off", () => {
  it("answers 404 with an empty body before it reads the session", async () => {
    const response = await GET(
      new Request("http://localhost/api/contacts/companies/options?query=a"),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("");
    expect(getSession).not.toHaveBeenCalled();
  });

  it("runs on the Node.js runtime", () => {
    expect(runtime).toBe("nodejs");
  });
});
