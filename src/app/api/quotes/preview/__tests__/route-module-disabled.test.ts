import { describe, expect, it, vi } from "vitest";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));

vi.mock("@/gato.config", () => ({
  default: { modules: { quotes: { enabled: false } } },
}));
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

import { POST, runtime } from "../route";

describe("POST /api/quotes/preview with the quotes turned off", () => {
  it("answers 404 with an empty body before it reads the session", async () => {
    const response = await POST(
      new Request("http://localhost/api/quotes/preview", {
        method: "POST",
        body: "{}",
      }),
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
