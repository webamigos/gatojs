// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { forbidden } = vi.hoisted(() => ({
  forbidden: (name: string) => () => {
    throw new Error(`worker code imported ${name}`);
  },
}));

vi.mock("react", forbidden("react"));
vi.mock("next/headers", forbidden("next/headers"));
vi.mock("next/cache", forbidden("next/cache"));
vi.mock("next/server", forbidden("next/server"));
vi.mock("next/navigation", forbidden("next/navigation"));
vi.mock("@/modules.generated", forbidden("@/modules.generated"));
vi.mock("@/modules.data.generated", () => ({
  modules: [
    { key: "storage", nav: [], routePrefixes: [] },
    { key: "uploads", nav: [], routePrefixes: [] },
  ],
}));
vi.mock("@/env", () => ({ env: {} }));
vi.mock("@/shared/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/shared/lib/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

describe("uploads worker code", () => {
  it("imports delete-orphaned-uploads without react, next or modules.generated", async () => {
    await expect(
      import("../services/jobs/delete-orphaned-uploads"),
    ).resolves.toHaveProperty("deleteOrphanedUploads");
  });

  it("imports dispatch-orphan-cleanup without react, next or modules.generated", async () => {
    await expect(
      import("../services/jobs/dispatch-orphan-cleanup"),
    ).resolves.toHaveProperty("dispatchOrphanCleanup");
  });

  it("imports upload-purposes without react, next or modules.generated", async () => {
    await expect(import("../services/upload-purposes")).resolves.toHaveProperty(
      "listUploadPurposes",
    );
  });
});
