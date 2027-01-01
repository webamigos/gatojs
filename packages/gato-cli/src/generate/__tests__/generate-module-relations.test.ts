import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generate } from "../index.js";
import { schemaFiles } from "../module-relations.js";

type TestModule = {
  name: string;
  requires?: string[];
  files?: string[];
  relations?: { model: string; field: string }[];
};

const tmpDirs: string[] = [];

const CORE_REGION = "// gato:relations:start\n// gato:relations:end\n";
const ALPHA_FILE = "prisma/schema/a.prisma";

const ALPHA = `model Alpha {
  id   String @id
  meta Json   @default("{}")

  // gato:relations:start
  // gato:relations:end

  @@map("alphas")
}
`;

const ALPHA_WITH_BETAS = `model Alpha {
  id   String @id
  meta Json   @default("{}")

  // gato:relations:start
  betas Beta[]
  // gato:relations:end

  @@map("alphas")
}
`;

const BETA = `model Beta {
  id      String @id
  alphaId String
  alpha   Alpha  @relation(fields: [alphaId], references: [id])

  // gato:relations:start
  // gato:relations:end
}
`;

const A: TestModule = { name: "a", files: [ALPHA_FILE] };
const B: TestModule = {
  name: "b",
  requires: ["a"],
  files: ["prisma/schema/b.prisma"],
  relations: [{ model: "Alpha", field: "betas Beta[]" }],
};

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function put(dir: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), content);
}

async function read(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

function manifestOf({ name, requires, files, relations }: TestModule) {
  return {
    name,
    version: "1.0.0",
    description: name,
    requires: requires ?? [],
    files: [`src/features/${name}/**`, ...(files ?? [])],
    schemaRelations: relations ?? [],
  };
}

async function writeModules(
  dir: string,
  installed: TestModule[],
  project: TestModule[] = [],
): Promise<void> {
  await put(
    dir,
    ".gato/state.json",
    JSON.stringify({
      gatoVersion: "0.0.0",
      gatoFormat: 13,
      locales: ["pl"],
      modules: Object.fromEntries(
        installed.map((module) => [
          module.name,
          { version: "1.0.0", manifest: manifestOf(module), files: {} },
        ]),
      ),
      projectModules: Object.fromEntries(
        project.map((module) => [
          module.name,
          { manifest: manifestOf(module) },
        ]),
      ),
    }),
  );
}

async function makeProject(options: {
  installed?: TestModule[];
  project?: TestModule[];
  schemas?: Record<string, string>;
}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-module-relations-"));
  tmpDirs.push(dir);
  await writeModules(dir, options.installed ?? [], options.project);
  await put(dir, "prisma/schema/auth.prisma", CORE_REGION);
  await put(dir, "prisma/schema/organizations.prisma", CORE_REGION);
  for (const [file, content] of Object.entries(options.schemas ?? {})) {
    await put(dir, `prisma/schema/${file}`, content);
  }
  return dir;
}

async function expectRefusal(
  dir: string,
  message: string,
  schemas: Record<string, string>,
): Promise<void> {
  const failure = await generate(dir).then(
    () => null,
    (error: Error) => error.message,
  );
  expect(failure).toBe(message);
  for (const [file, content] of Object.entries(schemas)) {
    expect(await read(dir, `prisma/schema/${file}`)).toBe(content);
  }
  expect(await read(dir, "prisma/schema/auth.prisma")).toBe(CORE_REGION);
  expect(existsSync(join(dir, "src/modules.generated.ts"))).toBe(false);
}

describe("generate: a relation to a model of another module", () => {
  it("writes the line into the region of that model and nowhere else", async () => {
    const dir = await makeProject({
      installed: [A, B],
      schemas: { "a.prisma": ALPHA, "b.prisma": BETA },
    });

    const { changed } = await generate(dir);

    expect(await read(dir, ALPHA_FILE)).toBe(ALPHA_WITH_BETAS);
    expect(await read(dir, "prisma/schema/b.prisma")).toBe(BETA);
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(CORE_REGION);
    expect(await read(dir, "prisma/schema/organizations.prisma")).toBe(
      CORE_REGION,
    );
    expect(changed.filter((file) => file.startsWith("prisma/"))).toEqual([
      "prisma/schema/a.prisma",
    ]);
    expect((await generate(dir)).changed).toEqual([]);
  });

  it("gives every model of one file only its own lines", async () => {
    const dir = await makeProject({
      installed: [
        A,
        {
          ...B,
          relations: [
            { model: "Alpha", field: "betas Beta[]" },
            { model: "AlphaLog", field: "logBetas Beta[]" },
            { model: "User", field: "userBetas Beta[]" },
          ],
        },
      ],
      schemas: {
        "a.prisma": `model AlphaLog {
  id String @id
  // gato:relations:start
  // gato:relations:end
}

model Alpha {
  id String @id
  // gato:relations:start
  // gato:relations:end
}

model AlphaNote {
  id String @id
  // gato:relations:start
  // gato:relations:end
}
`,
        "b.prisma": BETA,
      },
    });

    await generate(dir);

    expect(await read(dir, ALPHA_FILE)).toBe(`model AlphaLog {
  id String @id
  // gato:relations:start
  logBetas Beta[]
  // gato:relations:end
}

model Alpha {
  id String @id
  // gato:relations:start
  betas Beta[]
  // gato:relations:end
}

model AlphaNote {
  id String @id
  // gato:relations:start
  // gato:relations:end
}
`);
    expect(await read(dir, "prisma/schema/auth.prisma")).toBe(
      "// gato:relations:start\n  userBetas Beta[]\n// gato:relations:end\n",
    );
  });

  it("keeps the order of the modules, with the modules of the project last", async () => {
    const dir = await makeProject({
      installed: [
        A,
        {
          ...B,
          relations: [
            { model: "Alpha", field: "secondBetas Beta[]" },
            { model: "Alpha", field: "betas Beta[]" },
          ],
        },
        {
          name: "z",
          requires: ["a"],
          relations: [{ model: "Alpha", field: "zetas Zeta[]" }],
        },
      ],
      project: [
        {
          name: "deals",
          requires: ["a"],
          relations: [{ model: "Alpha", field: "deals Deal[]" }],
        },
      ],
      schemas: { "a.prisma": ALPHA, "b.prisma": BETA },
    });

    await generate(dir);

    expect(await read(dir, ALPHA_FILE)).toContain(
      "  // gato:relations:start\n  secondBetas Beta[]\n  betas Beta[]\n  zetas Zeta[]\n  deals Deal[]\n  // gato:relations:end\n",
    );
  });

  it("empties the region when no module adds a line any more", async () => {
    const dir = await makeProject({
      installed: [A],
      schemas: { "a.prisma": ALPHA_WITH_BETAS },
    });

    await generate(dir);

    expect(await read(dir, ALPHA_FILE)).toBe(ALPHA);
  });

  it("takes back a hand edit inside the region and keeps one outside of it", async () => {
    const dir = await makeProject({
      installed: [A, B],
      schemas: {
        "a.prisma": ALPHA_WITH_BETAS.replace("betas Beta[]", "mine Beta[]"),
        "b.prisma": `${BETA}// mine\n`,
      },
    });

    await generate(dir);

    expect(await read(dir, ALPHA_FILE)).toBe(ALPHA_WITH_BETAS);
    expect(await read(dir, "prisma/schema/b.prisma")).toBe(`${BETA}// mine\n`);
  });

  it("keeps the line ends of a Windows file", async () => {
    const dir = await makeProject({
      installed: [A, B],
      schemas: {
        "a.prisma":
          "model Alpha {\r\n  id String @id\r\n  // gato:relations:start\r\n  // gato:relations:end\r\n}\r\n",
        "b.prisma": BETA,
      },
    });

    await generate(dir);

    expect(await read(dir, ALPHA_FILE)).toBe(
      "model Alpha {\r\n  id String @id\r\n  // gato:relations:start\r\n  betas Beta[]\r\n  // gato:relations:end\r\n}\r\n",
    );
  });

  it("changes no schema file of a project without relations between modules", async () => {
    const withoutRegion = "model Alpha {\r\n  id String @id\n}";
    const dir = await makeProject({
      installed: [A, { ...B, relations: [] }],
      schemas: { "a.prisma": withoutRegion, "b.prisma": BETA },
    });

    const { changed } = await generate(dir);

    expect(changed.filter((file) => file.startsWith("prisma/"))).toEqual([]);
    expect(await read(dir, ALPHA_FILE)).toBe(withoutRegion);
    expect(await read(dir, "prisma/schema/b.prisma")).toBe(BETA);
  });
});

describe("generate: a refused relation to another module writes nothing", () => {
  it.each([
    ["is in no schema file", BETA],
    [
      "is only in a comment",
      "// model Alpha {\n//   id String @id\n//   // gato:relations:start\n//   // gato:relations:end\n// }\n",
    ],
    [
      "is only the start of another name",
      "model AlphaLog {\n  id String @id\n  // gato:relations:start\n  // gato:relations:end\n}\n",
    ],
  ])("the model %s", async (_case, schema) => {
    const schemas = { "other.prisma": schema };
    const dir = await makeProject({ installed: [A, B], schemas });

    await expectRefusal(
      dir,
      "Module b adds a relation to the model Alpha, but no installed module has it",
      schemas,
    );
  });

  it("the model has no region, although the next model of the file has one", async () => {
    const schemas = {
      "a.prisma": `model Alpha {
  id String @id
}

model Gamma {
  id String @id
  // gato:relations:start
  // gato:relations:end
}
`,
      "b.prisma": BETA,
    };
    const dir = await makeProject({ installed: [A, B], schemas });

    await expectRefusal(
      dir,
      "prisma/schema/a.prisma: the model Alpha has no region for relations of other modules; add these two lines inside it:\n  // gato:relations:start\n  // gato:relations:end",
      schemas,
    );
  });

  it.each([
    ["only the start", "  // gato:relations:start\n"],
    ["only the end", "  // gato:relations:end\n"],
    [
      "the end before the start",
      "  // gato:relations:end\n  // gato:relations:start\n",
    ],
    [
      "two regions",
      "  // gato:relations:start\n  // gato:relations:end\n  // gato:relations:start\n  // gato:relations:end\n",
    ],
  ])("the model has %s", async (_case, region) => {
    const schemas = {
      "a.prisma": `model Alpha {\n  id String @id\n${region}}\n`,
      "b.prisma": BETA,
    };
    const dir = await makeProject({ installed: [A, B], schemas });

    await expectRefusal(
      dir,
      "prisma/schema/a.prisma: malformed region gato:relations",
      schemas,
    );
  });

  it.each([
    ["by name", [ALPHA_FILE]],
    ["by a glob", ["prisma/schema/a*.prisma"]],
  ])(
    "requires does not name the module that owns the file %s",
    async (_case, files) => {
      const schemas = { "a.prisma": ALPHA, "b.prisma": BETA };
      const dir = await makeProject({
        installed: [
          { name: "a", files },
          { ...B, requires: ["c"] },
          { name: "c", requires: ["a"] },
        ],
        schemas,
      });

      await expectRefusal(
        dir,
        "Module b adds a relation to the model Alpha of the module a, but does not name a in requires",
        schemas,
      );
    },
  );

  it("requires of a module of the project is checked too", async () => {
    const schemas = { "a.prisma": ALPHA, "b.prisma": BETA };
    const dir = await makeProject({
      installed: [A],
      project: [{ ...B, requires: [] }],
      schemas,
    });

    await expectRefusal(
      dir,
      "Module b adds a relation to the model Alpha of the module a, but does not name a in requires",
      schemas,
    );
  });
});

describe("generate: a relation that needs no requires", () => {
  it.each([
    [
      "a model of the module itself",
      [{ ...B, requires: [], files: [ALPHA_FILE] }],
    ],
    ["a model in a file that no module owns", [{ ...B, requires: [] }]],
    [
      "a model of core other than User and Organization",
      [
        { name: "core", files: [ALPHA_FILE] },
        { ...B, requires: [] },
      ],
    ],
  ])("%s", async (_case, installed) => {
    const dir = await makeProject({
      installed,
      schemas: { "a.prisma": ALPHA },
    });

    await generate(dir);

    expect(await read(dir, ALPHA_FILE)).toBe(ALPHA_WITH_BETAS);
  });
});

describe("generate: what counts as a schema file", () => {
  it("leaves a file that is not a Prisma schema as it was", async () => {
    const dir = await makeProject({
      installed: [A, B],
      schemas: { "a.prisma": ALPHA, "b.prisma": BETA, "notes.md": ALPHA },
    });

    await generate(dir);

    expect(await read(dir, "prisma/schema/notes.md")).toBe(ALPHA);
    expect(await read(dir, ALPHA_FILE)).toBe(ALPHA_WITH_BETAS);
  });

  it("passes over a directory next to the schema files", async () => {
    const dir = await makeProject({
      installed: [A, B],
      schemas: {
        "a.prisma": ALPHA,
        "b.prisma": BETA,
        "old/a.prisma": ALPHA,
      },
    });

    await generate(dir);

    expect(await read(dir, "prisma/schema/old/a.prisma")).toBe(ALPHA);
    expect(await read(dir, ALPHA_FILE)).toBe(ALPHA_WITH_BETAS);
  });

  it("finds no schema files in a project without the schema directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gato-module-relations-"));
    tmpDirs.push(dir);

    expect(await schemaFiles(dir)).toEqual([]);
  });

  it("reports a schema path that is a file instead of a directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gato-module-relations-"));
    tmpDirs.push(dir);
    await put(dir, "prisma/schema", "model Alpha {}\n");

    await expect(schemaFiles(dir)).rejects.toMatchObject({ code: "ENOTDIR" });
  });
});
