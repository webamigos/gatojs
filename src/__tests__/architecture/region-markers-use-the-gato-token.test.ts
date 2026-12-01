import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const REGION_FILES: Record<string, string[]> = {
  "prisma/schema/auth.prisma": [
    "// gato:relations:start",
    "// gato:relations:end",
  ],
  "prisma/schema/organizations.prisma": [
    "// gato:relations:start",
    "// gato:relations:end",
  ],
  ".env.example": ["# gato:modules:start", "# gato:modules:end"],
  ".env.selfhost.example": ["# gato:modules:start", "# gato:modules:end"],
  "docker-compose.yml": ["# gato:services:start", "# gato:services:end"],
  "docker-compose.selfhost.yml": [
    "# gato:services:start",
    "# gato:services:end",
  ],
  Dockerfile: ["# gato:workspaces:start", "# gato:workspaces:end"],
  ".github/workflows/ci.yml": [
    "# gato:ci-integration:start",
    "# gato:ci-integration:end",
  ],
  ".github/workflows/mutation.yml": [
    "# gato:ci-integration:start",
    "# gato:ci-integration:end",
  ],
};

const existingRegionFiles = Object.entries(REGION_FILES).filter(([file]) =>
  fs.existsSync(path.join(repoRoot, file)),
);

describe("region files use the gato marker token", () => {
  it.each(existingRegionFiles)("%s carries gato markers", (file, markers) => {
    const text = fs.readFileSync(path.join(repoRoot, file), "utf8");
    for (const marker of markers) {
      expect(text).toContain(marker);
    }
  });

  it.each(existingRegionFiles)("%s has no wa markers left", (file) => {
    const text = fs.readFileSync(path.join(repoRoot, file), "utf8");
    expect(text.match(/\bwa:[a-z-]+:(start|end)/g)).toBeNull();
  });
});
