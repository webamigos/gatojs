import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generate } from "../index.js";

const tmpDirs: string[] = [];

const CI_YML = [
  "jobs:",
  "  integration:",
  "    steps:",
  "      - name: Install dependencies",
  "        run: npm ci",
  "",
  "      # gato:ci-integration:start",
  "      # gato:ci-integration:end",
  "",
  "      - name: Integration tests",
  "        run: npm run test:integration",
  "",
].join("\n");

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function makeProject(
  modules: Record<
    string,
    { ciSteps?: string; env?: { name: string; example: string }[] }
  >,
  ciYml: string = CI_YML,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "wa-ci-steps-"));
  tmpDirs.push(dir);
  const entries = Object.fromEntries(
    Object.entries(modules).map(([name, spec]) => [
      name,
      {
        version: "1.0.0",
        manifest: {
          name,
          version: "1.0.0",
          description: name,
          files: [`src/features/${name}/**`],
          ciSteps: spec.ciSteps ?? null,
          env: spec.env ?? [],
        },
        files: {},
      },
    ]),
  );
  await put(
    dir,
    ".gato/state.json",
    JSON.stringify({
      gatoVersion: "0.0.0",
      gatoFormat: 13,
      locales: ["pl"],
      modules: entries,
    }),
  );
  for (const name of Object.keys(modules)) {
    await put(dir, `src/features/${name}/module.ts`, "export default {};");
  }
  await put(dir, ".github/workflows/ci.yml", ciYml);
  return dir;
}

async function readCi(dir: string): Promise<string> {
  return readFile(join(dir, ".github/workflows/ci.yml"), "utf8");
}

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("generate: region ci-integration", () => {
  it("moduł bez ciSteps zostawia ci.yml bez zmian", async () => {
    const dir = await makeProject({ alpha: {} });
    await generate(dir);
    expect(await readCi(dir)).toBe(CI_YML);
  });

  it("dwa kroki z pliku ciSteps trafiają do regionu z wcięciem 6 spacji", async () => {
    const dir = await makeProject({
      uploads: { ciSteps: "ci/uploads.integration-steps.yml" },
    });
    await put(
      dir,
      "ci/uploads.integration-steps.yml",
      [
        "- name: Start storage",
        "  run: docker compose up -d minio",
        "- name: Wait for storage",
        "  run: ./wait.sh",
        "",
      ].join("\n"),
    );
    await generate(dir);
    expect(await readCi(dir)).toBe(
      [
        "jobs:",
        "  integration:",
        "    steps:",
        "      - name: Install dependencies",
        "        run: npm ci",
        "",
        "      # gato:ci-integration:start",
        "      - name: Start storage",
        "        run: docker compose up -d minio",
        "      - name: Wait for storage",
        "        run: ./wait.sh",
        "      # gato:ci-integration:end",
        "",
        "      - name: Integration tests",
        "        run: npm run test:integration",
        "",
      ].join("\n"),
    );
  });

  it("fragment czytany z katalogu projektu, nie z kitu", async () => {
    const dir = await makeProject({ uploads: { ciSteps: "ci/steps.yml" } });
    await put(dir, "ci/steps.yml", "- run: from-project\n");
    await put(dir, "kit/ci/steps.yml", "- run: from-kit\n");
    await generate(dir);
    const ci = await readCi(dir);
    expect(ci).toContain("      - run: from-project\n");
    expect(ci).not.toContain("from-kit");
  });

  it("dwa moduły: fragmenty w kolejności modułów oddzielone pustą linią", async () => {
    const dir = await makeProject({
      alpha: { ciSteps: "ci/alpha.yml" },
      beta: { ciSteps: "ci/beta.yml" },
    });
    await put(dir, "ci/alpha.yml", "- run: alpha\n\n");
    await put(dir, "ci/beta.yml", "- run: beta\n");
    await generate(dir);
    expect(await readCi(dir)).toContain(
      "      # gato:ci-integration:start\n      - run: alpha\n\n      - run: beta\n      # gato:ci-integration:end\n",
    );
  });

  it("pusta linia wewnątrz fragmentu nie dostaje wcięcia", async () => {
    const dir = await makeProject({ alpha: { ciSteps: "ci/alpha.yml" } });
    await put(dir, "ci/alpha.yml", "- run: a\n\n- run: b\n");
    await generate(dir);
    expect(await readCi(dir)).toContain(
      "      - run: a\n\n      - run: b\n      # gato:ci-integration:end",
    );
  });

  it("brak pliku ciSteps wskazanego w manifeście → błąd", async () => {
    const dir = await makeProject({ alpha: { ciSteps: "ci/missing.yml" } });
    await expect(generate(dir)).rejects.toThrow();
  });

  it("drugie generate nie zmienia wyniku", async () => {
    const dir = await makeProject({ alpha: { ciSteps: "ci/alpha.yml" } });
    await put(dir, "ci/alpha.yml", "- run: a\n");
    await generate(dir);
    const first = await readCi(dir);
    await generate(dir);
    expect(await readCi(dir)).toBe(first);
  });
});

const CI_YML_WITHOUT_MARKERS = [
  "jobs:",
  "  integration:",
  "    steps:",
  "      - name: Install dependencies",
  "        run: npm ci",
  "",
  "      - name: Integration tests",
  "        run: npm run test:integration",
  "",
].join("\n");

const CI_YML_ONLY_START = [
  "jobs:",
  "  integration:",
  "    steps:",
  "      # gato:ci-integration:start",
  "      - name: Integration tests",
  "        run: npm run test:integration",
  "",
].join("\n");

const CI_YML_ONLY_END = [
  "jobs:",
  "  integration:",
  "    steps:",
  "      - name: Integration tests",
  "        run: npm run test:integration",
  "      # gato:ci-integration:end",
  "",
].join("\n");

async function snapshotDir(dir: string): Promise<Record<string, string>> {
  const entries = await readdir(dir, { recursive: true });
  const snapshot: Record<string, string> = {};
  for (const entry of entries.sort()) {
    const full = join(dir, entry);
    if ((await stat(full)).isFile())
      snapshot[entry] = await readFile(full, "utf8");
  }
  return snapshot;
}

describe("generate: plik bez markerów regionu", () => {
  it("ci.yml bez markerów i bez ciSteps → sukces, ci.yml bajt w bajt bez zmian", async () => {
    const dir = await makeProject({ alpha: {} }, CI_YML_WITHOUT_MARKERS);

    const { changed } = await generate(dir);

    expect(await readCi(dir)).toBe(CI_YML_WITHOUT_MARKERS);
    expect(changed).not.toContain(".github/workflows/ci.yml");
  });

  it("ci.yml bez markerów i bez ciSteps → pozostałe pliki generowane jak zwykle", async () => {
    const dir = await makeProject({ alpha: {} }, CI_YML_WITHOUT_MARKERS);

    const { changed } = await generate(dir);

    expect(changed).toContain("src/modules.generated.ts");
    expect(changed).toContain("src/modules.client.generated.ts");
    expect(changed).toContain("src/modules.data.generated.ts");
    expect(changed).toContain("src/server-registry.generated.ts");
    expect(changed).toContain("src/i18n/locales.generated.ts");
    expect(
      await readFile(join(dir, "src/modules.data.generated.ts"), "utf8"),
    ).toContain('import alphaModule from "@/features/alpha/module";');
  });

  it("ci.yml bez markerów, a moduł ma ciSteps → błąd brak regionu i żaden plik nie zmieniony", async () => {
    const dir = await makeProject(
      { uploads: { ciSteps: "ci/steps.yml" } },
      CI_YML_WITHOUT_MARKERS,
    );
    await put(dir, "ci/steps.yml", "- run: storage\n");
    const snap = await snapshotDir(dir);

    await expect(generate(dir)).rejects.toThrow(
      ".github/workflows/ci.yml: missing region gato:ci-integration; add lines with the markers gato:ci-integration:start and gato:ci-integration:end",
    );
    expect(await snapshotDir(dir)).toEqual(snap);
  });

  it("ci.yml tylko ze znacznikiem start i bez ciSteps → błąd malformed region", async () => {
    const dir = await makeProject({ alpha: {} }, CI_YML_ONLY_START);
    const snap = await snapshotDir(dir);

    await expect(generate(dir)).rejects.toThrow(
      ".github/workflows/ci.yml: malformed region gato:ci-integration",
    );
    expect(await snapshotDir(dir)).toEqual(snap);
  });

  it("ci.yml tylko ze znacznikiem end i bez ciSteps → błąd malformed region", async () => {
    const dir = await makeProject({ alpha: {} }, CI_YML_ONLY_END);

    await expect(generate(dir)).rejects.toThrow(
      ".github/workflows/ci.yml: malformed region gato:ci-integration",
    );
    expect(await readCi(dir)).toBe(CI_YML_ONLY_END);
  });

  it("ci.yml tylko ze znacznikiem start, a moduł ma ciSteps → błąd malformed region", async () => {
    const dir = await makeProject(
      { uploads: { ciSteps: "ci/steps.yml" } },
      CI_YML_ONLY_START,
    );
    await put(dir, "ci/steps.yml", "- run: storage\n");

    await expect(generate(dir)).rejects.toThrow(
      ".github/workflows/ci.yml: malformed region gato:ci-integration",
    );
    expect(await readCi(dir)).toBe(CI_YML_ONLY_START);
  });

  it(".env.example bez wa:modules i bez zmiennych modułów → sukces, plik bez zmian", async () => {
    const dir = await makeProject({ alpha: {} });
    await put(dir, ".env.example", "DATABASE_URL=x\n");

    const { changed } = await generate(dir);

    expect(await readFile(join(dir, ".env.example"), "utf8")).toBe(
      "DATABASE_URL=x\n",
    );
    expect(changed).not.toContain(".env.example");
  });

  it(".env.example bez wa:modules, a moduł ma zmienną → błąd brak regionu i żaden plik nie zmieniony", async () => {
    const dir = await makeProject({
      alpha: { env: [{ name: "ALPHA_TOKEN", example: "changeme" }] },
    });
    await put(dir, ".env.example", "DATABASE_URL=x\n");
    const snap = await snapshotDir(dir);

    await expect(generate(dir)).rejects.toThrow(
      ".env.example: missing region gato:modules; add lines with the markers gato:modules:start and gato:modules:end",
    );
    expect(await snapshotDir(dir)).toEqual(snap);
  });
});

const MUTATION_YML = [
  "jobs:",
  "  mutation-integration:",
  "    steps:",
  "      - name: Install dependencies",
  "        run: npm ci",
  "",
  "      # gato:ci-integration:start",
  "      # gato:ci-integration:end",
  "",
  "      - name: Stryker (integration)",
  "        run: npm run test:mutation:integration",
  "",
].join("\n");

const MUTATION_YML_WITHOUT_MARKERS = [
  "jobs:",
  "  mutation-integration:",
  "    steps:",
  "      - name: Install dependencies",
  "        run: npm ci",
  "",
  "      - name: Stryker (integration)",
  "        run: npm run test:mutation:integration",
  "",
].join("\n");

const MUTATION_PATH = ".github/workflows/mutation.yml";

async function readMutation(dir: string): Promise<string> {
  return readFile(join(dir, MUTATION_PATH), "utf8");
}

async function makeUploadsProject(mutationYml: string | null): Promise<string> {
  const dir = await makeProject({
    uploads: {
      ciSteps: "ci/uploads.integration-steps.yml",
      env: [{ name: "S3_BUCKET", example: "uploads" }],
    },
  });
  await put(dir, ".env.example", "# gato:modules:start\n# gato:modules:end\n");
  await put(
    dir,
    "ci/uploads.integration-steps.yml",
    [
      "- name: Start MinIO",
      "  run: docker compose up -d minio",
      "- name: Create bucket",
      "  run: ./create-bucket.sh",
      "",
    ].join("\n"),
  );
  if (mutationYml !== null) {
    await put(dir, MUTATION_PATH, mutationYml);
  }
  return dir;
}

describe("generate: region ci-integration w mutation.yml", () => {
  it("kroki z ciSteps trafiają do regionu mutation.yml z wcięciem 6 spacji", async () => {
    const dir = await makeUploadsProject(MUTATION_YML);

    await generate(dir);

    expect(await readMutation(dir)).toBe(
      [
        "jobs:",
        "  mutation-integration:",
        "    steps:",
        "      - name: Install dependencies",
        "        run: npm ci",
        "",
        "      # gato:ci-integration:start",
        "      - name: Start MinIO",
        "        run: docker compose up -d minio",
        "      - name: Create bucket",
        "        run: ./create-bucket.sh",
        "      # gato:ci-integration:end",
        "",
        "      - name: Stryker (integration)",
        "        run: npm run test:mutation:integration",
        "",
      ].join("\n"),
    );
  });

  it("mutation.yml i ci.yml dostają ten sam region ci-integration", async () => {
    const dir = await makeUploadsProject(MUTATION_YML);

    await generate(dir);

    const region =
      "      # gato:ci-integration:start\n      - name: Start MinIO\n        run: docker compose up -d minio\n      - name: Create bucket\n        run: ./create-bucket.sh\n      # gato:ci-integration:end\n";
    expect(await readMutation(dir)).toContain(region);
    expect(await readCi(dir)).toContain(region);
  });

  it("mutation.yml zmieniony przez generate trafia do listy changed", async () => {
    const dir = await makeUploadsProject(MUTATION_YML);

    const { changed } = await generate(dir);

    expect(changed).toContain(MUTATION_PATH);
  });

  it("moduł bez ciSteps zostawia mutation.yml bez zmian", async () => {
    const dir = await makeProject({ alpha: {} });
    await put(dir, MUTATION_PATH, MUTATION_YML);

    const { changed } = await generate(dir);

    expect(await readMutation(dir)).toBe(MUTATION_YML);
    expect(changed).not.toContain(MUTATION_PATH);
  });

  it("projekt bez mutation.yml: generate przechodzi i nie tworzy pliku", async () => {
    const dir = await makeUploadsProject(null);

    await generate(dir);

    await expect(stat(join(dir, MUTATION_PATH))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("mutation.yml bez markerów, a moduł ma ciSteps → błąd brak regionu i żaden plik nie zmieniony", async () => {
    const dir = await makeUploadsProject(MUTATION_YML_WITHOUT_MARKERS);
    const snap = await snapshotDir(dir);

    await expect(generate(dir)).rejects.toThrow(
      ".github/workflows/mutation.yml: missing region gato:ci-integration; add lines with the markers gato:ci-integration:start and gato:ci-integration:end",
    );
    expect(await snapshotDir(dir)).toEqual(snap);
  });

  it("drugie generate nie zmienia mutation.yml", async () => {
    const dir = await makeUploadsProject(MUTATION_YML);
    await generate(dir);
    const first = await readMutation(dir);

    const { changed } = await generate(dir);

    expect(await readMutation(dir)).toBe(first);
    expect(changed).not.toContain(MUTATION_PATH);
  });
});

const INVOICES_STEPS = "src/features/invoices/ci-steps.yml";
const NOT_A_LIST =
  "src/features/invoices/ci-steps.yml must be a YAML list of workflow steps";

const INVALID_STEPS: [string, string][] = [
  ["a map", "steps: []\n"],
  ["a text", "npm test\n"],
  ["a list with a text", "- npm test\n"],
  ["a text after a valid step", "- run: npm test\n- npm test\n"],
  ["a text before a valid step", "- npm test\n- run: npm test\n"],
  ["a list with an empty item", "- run: npm test\n-\n"],
  ["a list inside the list", "- - run: npm test\n"],
  ["an empty list", "[]\n"],
  ["an empty file", ""],
  ["only comments", "# start redis\n# later\n"],
];

async function invoicesProject(content: string): Promise<string> {
  const dir = await makeProject({ invoices: { ciSteps: INVOICES_STEPS } });
  await put(dir, INVOICES_STEPS, content);
  return dir;
}

async function errorOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "no error";
}

describe("generate: the content of a ciSteps file", () => {
  it("fails on broken YAML with the name of the file and changes no file", async () => {
    const dir = await invoicesProject('- name: "Start\n');
    const before = await snapshotDir(dir);
    expect(await errorOf(generate(dir))).toMatch(
      /^src\/features\/invoices\/ci-steps\.yml is not valid YAML: \S/,
    );
    expect(await snapshotDir(dir)).toEqual(before);
  });

  it.each(INVALID_STEPS)(
    "refuses %s and changes no file",
    async (_name, content) => {
      const dir = await invoicesProject(content);
      const before = await snapshotDir(dir);
      expect(await errorOf(generate(dir))).toBe(NOT_A_LIST);
      expect(await snapshotDir(dir)).toEqual(before);
    },
  );

  it("refuses the file when only mutation.yml takes the steps", async () => {
    const dir = await invoicesProject("steps: []\n");
    await rm(join(dir, ".github/workflows/ci.yml"));
    await put(dir, MUTATION_PATH, MUTATION_YML);
    expect(await errorOf(generate(dir))).toBe(NOT_A_LIST);
    expect(await readMutation(dir)).toBe(MUTATION_YML);
  });

  it("keeps the comments and blank lines around a valid list", async () => {
    const dir = await invoicesProject(
      "# invoices\n\n- name: Start\n  run: ./start.sh # now\n\n# end\n\n",
    );
    await generate(dir);
    expect(await readCi(dir)).toBe(
      [
        "jobs:",
        "  integration:",
        "    steps:",
        "      - name: Install dependencies",
        "        run: npm ci",
        "",
        "      # gato:ci-integration:start",
        "      # invoices",
        "",
        "      - name: Start",
        "        run: ./start.sh # now",
        "",
        "      # end",
        "      # gato:ci-integration:end",
        "",
        "      - name: Integration tests",
        "        run: npm run test:integration",
        "",
      ].join("\n"),
    );
  });

  it("does not check the keys of a step", async () => {
    const dir = await invoicesProject("- nmae: Start\n  rnu: ./start.sh\n");
    await generate(dir);
    expect(await readCi(dir)).toContain(
      "      # gato:ci-integration:start\n      - nmae: Start\n        rnu: ./start.sh\n      # gato:ci-integration:end\n",
    );
  });
});

describe("generate: ciSteps files of two modules", () => {
  async function twoModules(alpha: string, invoices: string): Promise<string> {
    const dir = await makeProject({
      alpha: { ciSteps: "ci/alpha.yml" },
      invoices: { ciSteps: INVOICES_STEPS },
    });
    await put(dir, "ci/alpha.yml", alpha);
    await put(dir, INVOICES_STEPS, invoices);
    return dir;
  }

  it("names the second file when only the second is not a list", async () => {
    const dir = await twoModules("- run: alpha\n", "steps: []\n");
    const before = await snapshotDir(dir);
    expect(await errorOf(generate(dir))).toBe(NOT_A_LIST);
    expect(await snapshotDir(dir)).toEqual(before);
  });

  it("names the second file when only the second is broken YAML", async () => {
    const dir = await twoModules("- run: alpha\n", '- name: "Start\n');
    expect(await errorOf(generate(dir))).toMatch(
      /^src\/features\/invoices\/ci-steps\.yml is not valid YAML: /,
    );
  });

  it("names the first file when only the first is not a list", async () => {
    const dir = await twoModules("steps: []\n", "- run: invoices\n");
    expect(await errorOf(generate(dir))).toBe(
      "ci/alpha.yml must be a YAML list of workflow steps",
    );
  });
});

const repositoryRoot = join(import.meta.dirname, "../../../../..");
const shippedManifests = join(repositoryRoot, "gato/modules");

describe.skipIf(!existsSync(shippedManifests))(
  "generate: the ciSteps files of GatoJS modules",
  () => {
    it("are the files of jobs and storage", async () => {
      const files: string[] = [];
      for (const name of await readdir(shippedManifests)) {
        const manifest = JSON.parse(
          await readFile(join(shippedManifests, name), "utf8"),
        ) as { ciSteps?: string | null };
        files.push(...(manifest.ciSteps ? [manifest.ciSteps] : []));
      }
      expect(files.sort()).toEqual([
        "ci/jobs.integration-steps.yml",
        "ci/storage.integration-steps.yml",
      ]);
    });

    it.each([
      ["ci/jobs.integration-steps.yml", "      - name: Start Redis\n"],
      ["ci/storage.integration-steps.yml", "      - name: Start MinIO\n"],
    ])("pass with %s", async (file, firstLine) => {
      const dir = await makeProject({ invoices: { ciSteps: file } });
      await put(dir, file, await readFile(join(repositoryRoot, file), "utf8"));
      await generate(dir);
      expect(await readCi(dir)).toContain(
        `      # gato:ci-integration:start\n${firstLine}`,
      );
    });
  },
);
