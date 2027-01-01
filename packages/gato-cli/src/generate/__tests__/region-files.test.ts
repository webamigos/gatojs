import { describe, expect, it } from "vitest";
import { isRegionFile } from "../targets.js";

describe("isRegionFile", () => {
  it.each([
    ".env.example",
    ".env.selfhost.example",
    ".github/workflows/ci.yml",
    ".github/workflows/mutation.yml",
    "Dockerfile",
    "docker-compose.selfhost.yml",
    "docker-compose.yml",
    "docker/worker.Dockerfile",
    "prisma/schema/auth.prisma",
    "prisma/schema/organizations.prisma",
    "prisma/schema/a.prisma",
    "prisma/schema/audit-logs.prisma",
  ])("%s may hold a region", (path) => {
    expect(isRegionFile(path)).toBe(true);
  });

  it.each([
    "prisma/schema/a/b.prisma",
    "prisma/schema/a.txt",
    "prisma/schema/a.prisma.bak",
    "prisma/schema/aprisma",
    "prisma/schema.prisma",
    "src/prisma/schema/a.prisma",
    "src/a.ts",
  ])("%s is hashed as it is", (path) => {
    expect(isRegionFile(path)).toBe(false);
  });
});
