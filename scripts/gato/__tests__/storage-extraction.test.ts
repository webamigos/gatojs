// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

function read(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), "utf8");
}

function readJson(relativePath: string): Record<string, unknown> {
  return JSON.parse(read(relativePath)) as Record<string, unknown>;
}

function exists(relativePath: string): boolean {
  return existsSync(path.join(repoRoot, relativePath));
}

function modulesRegion(relativePath: string): string[] {
  const region = read(relativePath)
    .split("# gato:modules:start")[1]
    ?.split("# gato:modules:end")[0];
  if (region === undefined) {
    throw new Error(`${relativePath} has no gato:modules region`);
  }
  return region.split(/\r?\n/);
}

function blockUnder(lines: string[], header: string): string[] {
  const start = lines.indexOf(header);
  if (start === -1) {
    return [];
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim() === "");
  return end === -1 ? rest : rest.slice(0, end);
}

type EnvEntry = {
  name: string;
  example: string;
  required: boolean;
  selfhostExample?: string;
};

const STORAGE_ENV: EnvEntry[] = [
  { name: "STORAGE_PROVIDER", example: "local", required: false },
  {
    name: "STORAGE_LOCAL_PATH",
    example: "./volumes/uploads",
    required: false,
    selfhostExample: "/app/volumes/uploads",
  },
  {
    name: "S3_ENDPOINT",
    example: "http://localhost:9000",
    required: false,
    selfhostExample: "http://minio:9000",
  },
  {
    name: "S3_REGION",
    example: "auto",
    required: false,
    selfhostExample: "us-east-1",
  },
  {
    name: "S3_ACCESS_KEY_ID",
    example: "minioadmin",
    required: false,
    selfhostExample: "",
  },
  {
    name: "S3_SECRET_ACCESS_KEY",
    example: "minioadmin",
    required: false,
    selfhostExample: "",
  },
  { name: "S3_SESSION_TOKEN", example: "", required: false },
  {
    name: "S3_BUCKET",
    example: "{{projectSlug}}-uploads",
    required: false,
  },
  { name: "S3_FORCE_PATH_STYLE", example: "true", required: false },
];

const MOVED_PRODUCTION_FILES = [
  "services/storage-env.ts",
  "services/local-storage.ts",
  "services/s3-storage.ts",
  "services/path-inside.ts",
  "services/content-disposition.ts",
  "services/storage.ts",
  "contracts/storage.types.ts",
  "env.ts",
];

const MOVED_TEST_FILES = [
  "__tests__/env.test.ts",
  "__tests__/env-example.test.ts",
  "services/__tests__/storage-env.test.ts",
  "services/__tests__/storage-local-env.test.ts",
  "services/__tests__/storage.test.ts",
  "services/__tests__/storage-list.test.ts",
  "services/__tests__/storage-list.integration.test.ts",
  "services/__tests__/storage.integration.test.ts",
  "services/__tests__/local-storage.test.ts",
  "services/__tests__/local-storage-list.test.ts",
  "services/__tests__/s3-storage-list.test.ts",
  "services/__tests__/create-object-storage.test.ts",
  "services/__tests__/path-inside.test.ts",
  "services/__tests__/content-disposition.test.ts",
];

describe("the storage module manifest", () => {
  const manifest = () => readJson("gato/modules/storage.json");

  it("is named storage, needs core 0.93.0 or newer and requires nothing", () => {
    expect(manifest()).toMatchObject({
      name: "storage",
      description: "Object storage for other modules: local disk or S3, no UI",
      requiresCore: ">=0.93.0",
      requires: [],
    });
  });

  it("owns the feature directory, the route of the links and the renamed docker and ci files, and no schema", () => {
    expect(manifest().files).toEqual([
      "src/features/storage/**",
      "src/app/api/storage/**",
      "docker/storage.compose.yml",
      "docker/storage.selfhost.compose.yml",
      "ci/storage.integration-steps.yml",
    ]);
  });

  it("points compose, selfhostCompose and ciSteps at the renamed files", () => {
    expect(manifest()).toMatchObject({
      compose: "docker/storage.compose.yml",
      selfhostCompose: "docker/storage.selfhost.compose.yml",
      ciSteps: "ci/storage.integration-steps.yml",
    });
  });

  it("declares the S3 client and its presigner, in one version, as its only dependencies", () => {
    expect(manifest().dependencies).toEqual({
      "@aws-sdk/client-s3": "^3.1194.0",
      "@aws-sdk/s3-request-presigner": "^3.1194.0",
    });
  });

  it("declares the nine storage env variables in the original order with their examples", () => {
    expect(manifest().env).toEqual(STORAGE_ENV);
  });

  it("has no schema relations and no workspaces", () => {
    expect(manifest().schemaRelations).toEqual([]);
    expect(manifest().workspaces).toEqual([]);
  });
});

describe("the uploads module manifest after the extraction", () => {
  const manifest = () => readJson("gato/modules/uploads.json");

  it("requires storage", () => {
    expect(manifest().requires).toEqual(["storage"]);
  });

  it("no longer lists the renamed docker and ci files", () => {
    expect(manifest().files).toEqual([
      "prisma/schema/uploads.prisma",
      "src/features/uploads/**",
      "src/app/api/uploads/**",
    ]);
  });

  it("keeps file-type and sharp but not the S3 client", () => {
    expect(Object.keys(manifest().dependencies as object).sort()).toEqual([
      "file-type",
      "sharp",
    ]);
  });

  it("has no env variables and no compose or ci steps", () => {
    expect(manifest().env).toEqual([]);
    expect(manifest().compose ?? null).toBeNull();
    expect(manifest().selfhostCompose ?? null).toBeNull();
    expect(manifest().ciSteps ?? null).toBeNull();
  });

  it("keeps its schema relations", () => {
    expect(manifest().schemaRelations).toEqual([
      { model: "User", field: "uploads Upload[]" },
      { model: "Organization", field: "uploads Upload[]" },
    ]);
  });
});

describe("dependency ownership across module manifests", () => {
  it("lists @aws-sdk/client-s3 in the storage manifest only", () => {
    const owners = readdirSync(path.join(repoRoot, "gato/modules"))
      .filter((file) => file.endsWith(".json"))
      .filter((file) => {
        const manifest = readJson(`gato/modules/${file}`) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        return (
          "@aws-sdk/client-s3" in (manifest.dependencies ?? {}) ||
          "@aws-sdk/client-s3" in (manifest.devDependencies ?? {})
        );
      });
    expect(owners).toEqual(["storage.json"]);
  });
});

describe("the files of the extraction on disk", () => {
  it.each(MOVED_PRODUCTION_FILES)(
    "src/features/storage/%s exists and the uploads copy is gone",
    (file) => {
      expect(exists(`src/features/storage/${file}`)).toBe(true);
      expect(exists(`src/features/uploads/${file}`)).toBe(false);
    },
  );

  it.each(MOVED_TEST_FILES)(
    "src/features/storage/%s exists and the uploads copy is gone",
    (file) => {
      expect(exists(`src/features/storage/${file}`)).toBe(true);
      expect(exists(`src/features/uploads/${file}`)).toBe(false);
    },
  );

  it.each([
    "src/features/storage/module.ts",
    "src/features/storage/extension-points.json",
    "src/features/storage/api.ts",
    "docker/storage.compose.yml",
    "docker/storage.selfhost.compose.yml",
    "ci/storage.integration-steps.yml",
  ])("%s exists", (file) => {
    expect(exists(file)).toBe(true);
  });

  it.each([
    "docker/uploads.compose.yml",
    "docker/uploads.selfhost.compose.yml",
    "ci/uploads.integration-steps.yml",
  ])("%s no longer exists", (file) => {
    expect(exists(file)).toBe(false);
  });

  it("storage has no i18n, components, commands or Prisma access", () => {
    expect(exists("src/features/storage/i18n")).toBe(false);
    expect(exists("src/features/storage/components")).toBe(false);
    expect(exists("src/features/storage/services/commands")).toBe(false);
    expect(exists("prisma/schema/storage.prisma")).toBe(false);
  });

  it("keeps uploads-owned tests in place", () => {
    for (const file of [
      "src/features/uploads/services/__tests__/read-upload.test.ts",
      "src/features/uploads/services/__tests__/validate-upload.test.ts",
      "src/features/uploads/services/commands/__tests__/create-upload.test.ts",
    ]) {
      expect(exists(file)).toBe(true);
    }
  });
});

describe("the storage module definition", () => {
  it("has key storage, no navigation and no route prefixes", async () => {
    const { default: storageModule } =
      await import("@/features/storage/module");
    expect(storageModule).toMatchObject({
      key: "storage",
      nav: [],
      routePrefixes: [],
    });
  });

  it("declares experimental extension points with the module description", () => {
    expect(
      readJson("src/features/storage/extension-points.json"),
    ).toMatchObject({
      stability: "experimental",
      description: "Object storage for other modules: local disk or S3",
    });
  });

  it("api.ts exports only the scoped surface, not the raw functions", () => {
    const source = read("src/features/storage/api.ts");
    expect(source).toMatch(/\bwithoutStorageScope\b/);
    expect(source).toMatch(/\blistObjects\b/);
    expect(source).not.toMatch(/\blistObjectPrefixes\b/);
    expect(source).not.toMatch(
      /export \{[^}]*\} from "\.\/services\/storage";/,
    );
  });
});

describe("uploads call sites", () => {
  it.each([
    "src/features/uploads/services/commands/create-upload.ts",
    "src/features/uploads/services/commands/upload-commands.ts",
    "src/features/uploads/services/jobs/delete-orphaned-uploads.ts",
    "src/features/uploads/services/jobs/dispatch-orphan-cleanup.ts",
    "src/features/uploads/services/read-upload.ts",
  ])("%s imports the scoped storage api and not the raw provider", (file) => {
    const source = read(file);
    expect(source).toContain('from "@/features/storage/api"');
    expect(source).not.toContain('from "@/features/storage/services/storage"');
    expect(source).not.toMatch(/from "(\.\.\/)*\.?\/?storage"/);
  });

  it.each([
    "putObject",
    "getObject",
    "deleteObject",
    "listObjects",
    "listObjectPrefixes",
  ])("storage/services/storage.ts has no export of %s in any form", (name) => {
    const source = read("src/features/storage/services/storage.ts");
    const exportStatements = source
      .split(/(?=^export\b)/m)
      .filter((statement) => statement.startsWith("export"));
    const word = new RegExp(`\\b${name}\\b`);
    const declaring = exportStatements.map((statement) => {
      const head = statement.split(/[({=;]/)[0] ?? "";
      const braces =
        statement.match(/^export\s*(type\s*)?\{[^}]*\}/)?.[0] ?? "";
      return `${head}${braces}`;
    });
    expect(declaring.filter((text) => word.test(text))).toEqual([]);
  });

  it("read-upload takes contentDisposition from the storage feature", () => {
    expect(read("src/features/uploads/services/read-upload.ts")).not.toContain(
      'from "./content-disposition"',
    );
  });

  it("the storage provider cache does not import the uploads env", () => {
    const source = read("src/features/storage/services/storage.ts");
    expect(source).not.toContain("uploads");
    expect(source).not.toContain("UploadsEnv");
  });
});

describe("gato.json placeholderFiles", () => {
  const placeholderFiles = () =>
    (readJson("gato/gato.json") as { placeholderFiles: string[] })
      .placeholderFiles;

  it("lists the storage docker and ci files", () => {
    expect(placeholderFiles()).toEqual(
      expect.arrayContaining([
        "docker/storage.compose.yml",
        "docker/storage.selfhost.compose.yml",
        "ci/storage.integration-steps.yml",
      ]),
    );
  });

  it("no longer lists the uploads docker and ci files", () => {
    const files = placeholderFiles();
    expect(files).not.toContain("docker/uploads.compose.yml");
    expect(files).not.toContain("docker/uploads.selfhost.compose.yml");
    expect(files).not.toContain("ci/uploads.integration-steps.yml");
  });
});

describe("the generated registry", () => {
  it("registers the storage env schema and no uploads env schema", () => {
    const source = read("src/server-registry.generated.ts");
    expect(source).toContain('{ module: "storage", value: storageEnvSchema }');
    expect(source).toContain(
      'import { envSchema as storageEnvSchema } from "@/features/storage/env";',
    );
    expect(source).not.toContain("uploadsEnvSchema");
    expect(source).not.toContain("@/features/uploads/env");
  });

  it("keeps the uploads events, jobs and schedules registered", () => {
    const source = read("src/server-registry.generated.ts");
    expect(source).toContain('{ module: "uploads", value: uploadsEvents }');
    expect(source).toContain('{ module: "uploads", value: uploadsJobs }');
    expect(source).toContain('{ module: "uploads", value: uploadsSchedules }');
  });

  it("records storage in the project state and lists it before uploads", () => {
    const state = readJson(".gato/state.json") as {
      modules: Record<
        string,
        { manifest: { name: string; requires: string[] } }
      >;
    };
    expect(Object.keys(state.modules)).toEqual(
      expect.arrayContaining(["storage", "uploads"]),
    );
    expect(state.modules.storage?.manifest.requires).toEqual([]);
    expect(state.modules.uploads?.manifest.requires).toEqual(["storage"]);
  });
});

describe("the env example regions", () => {
  const EXAMPLE_BLOCK = [
    "STORAGE_PROVIDER=local",
    "STORAGE_LOCAL_PATH=./volumes/uploads",
    "S3_ENDPOINT=http://localhost:9000",
    "S3_REGION=auto",
    "S3_ACCESS_KEY_ID=minioadmin",
    "S3_SECRET_ACCESS_KEY=minioadmin",
    "S3_SESSION_TOKEN=",
    "S3_BUCKET=gato-project-uploads",
    "S3_FORCE_PATH_STYLE=true",
  ];
  const SELFHOST_BLOCK = [
    "STORAGE_PROVIDER=local",
    "STORAGE_LOCAL_PATH=/app/volumes/uploads",
    "S3_ENDPOINT=http://minio:9000",
    "S3_REGION=us-east-1",
    "S3_ACCESS_KEY_ID=",
    "S3_SECRET_ACCESS_KEY=",
    "S3_SESSION_TOKEN=",
    "S3_BUCKET=gato-project-uploads",
    "S3_FORCE_PATH_STYLE=true",
  ];

  it(".env.example has a # storage block with the nine variables and no # uploads header", () => {
    const lines = modulesRegion(".env.example");
    expect(blockUnder(lines, "# storage")).toEqual(EXAMPLE_BLOCK);
    expect(lines).not.toContain("# uploads");
  });

  it(".env.selfhost.example has a # storage block with the nine variables and no # uploads header", () => {
    const lines = modulesRegion(".env.selfhost.example");
    expect(blockUnder(lines, "# storage")).toEqual(SELFHOST_BLOCK);
    expect(lines).not.toContain("# uploads");
  });
});

describe("mutation gate and ratchet floor re-keying", () => {
  type Allowed = { file: string };
  const gate = () =>
    readJson("mutation-gate.json") as {
      critical: string[];
      allowed: Allowed[];
    };
  const floor = () =>
    readJson("ratchet-floor.json") as {
      critical: string[];
      allowedPerFile: Record<string, number>;
    };

  it("mutation-gate.json marks storage services critical and keeps uploads services critical", () => {
    expect(gate().critical).toEqual(
      expect.arrayContaining([
        "src/features/storage/services/",
        "src/features/uploads/services/",
      ]),
    );
  });

  it("ratchet-floor.json marks storage services critical and keeps uploads services critical", () => {
    expect(floor().critical).toEqual(
      expect.arrayContaining([
        "src/features/storage/services/",
        "src/features/uploads/services/",
      ]),
    );
  });

  it("has no allowed entries for the storage services or for the old provider paths", () => {
    const files = gate().allowed.map((entry) => entry.file);
    expect(
      files.filter((file) => file.startsWith("src/features/storage/services/")),
    ).toEqual([]);
    expect(files).not.toContain(
      "src/features/uploads/services/local-storage.ts",
    );
    expect(files).not.toContain("src/features/uploads/services/s3-storage.ts");
  });

  it("the jobs allowed entries stay under uploads", () => {
    const files = gate().allowed.map((entry) => entry.file);
    expect(
      files.filter(
        (file) =>
          file ===
          "src/features/uploads/services/jobs/delete-orphaned-uploads.ts",
      ),
    ).toHaveLength(6);
    expect(
      files.filter(
        (file) =>
          file ===
          "src/features/uploads/services/jobs/dispatch-orphan-cleanup.ts",
      ),
    ).toHaveLength(7);
  });

  it("allowedPerFile has no storage provider entries and the jobs counts stayed", () => {
    const perFile = floor().allowedPerFile;
    expect(
      Object.keys(perFile).filter((file) =>
        file.startsWith("src/features/storage/services/"),
      ),
    ).toEqual([]);
    expect(perFile).not.toHaveProperty(
      "src/features/uploads/services/local-storage.ts",
    );
    expect(perFile).not.toHaveProperty(
      "src/features/uploads/services/s3-storage.ts",
    );
    expect(
      perFile["src/features/uploads/services/jobs/delete-orphaned-uploads.ts"],
    ).toBe(6);
    expect(
      perFile["src/features/uploads/services/jobs/dispatch-orphan-cleanup.ts"],
    ).toBe(7);
  });
});

describe("the gatojs workflow", () => {
  it("runs the preset-store integration test from the storage feature", () => {
    const workflow = read(".github/workflows/gatojs.yml");
    expect(workflow).toContain(
      "src/features/storage/services/__tests__/storage.integration.test.ts",
    );
    expect(workflow).not.toContain(
      "src/features/uploads/services/__tests__/storage.integration.test.ts",
    );
  });
});
