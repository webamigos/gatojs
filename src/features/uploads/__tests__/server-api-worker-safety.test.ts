// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { forbidden } = vi.hoisted(() => ({
  forbidden: (name: string) => () => {
    throw new Error(`worker code imported ${name}`);
  },
}));

vi.mock("sharp", forbidden("sharp"));
vi.mock("react", forbidden("react"));
vi.mock("next/headers", forbidden("next/headers"));
vi.mock("next/cache", forbidden("next/cache"));
vi.mock("next/server", forbidden("next/server"));
vi.mock("next/navigation", forbidden("next/navigation"));
vi.mock("next-intl/server", forbidden("next-intl/server"));
vi.mock("@/shared/lib/auth", forbidden("@/shared/lib/auth"));
vi.mock("@/modules.generated", forbidden("@/modules.generated"));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));

describe("the server API of uploads", () => {
  it.each(["saveUpload", "openUpload", "deleteUpload"])(
    "exports %s without loading sharp, Next, React or the session",
    async (name) => {
      const api: Record<string, unknown> = await import("../api");

      expect(api[name]).toBeTypeOf("function");
    },
  );

  it("exports the data scope of uploads, also for a job", async () => {
    const api: Record<string, unknown> = await import("../api");

    expect(api.uploadScope).toMatchObject({ model: "Upload" });
  });
});
