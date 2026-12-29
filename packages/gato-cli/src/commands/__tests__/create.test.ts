import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generate } from "../../generate/index.js";
import { readState } from "../../manifest/state.js";
import type { Prompter, SelectChoice } from "../../process/prompter.js";
import { readlinePrompter } from "../../process/prompter.js";
import type { Runner } from "../../process/runner.js";
import {
  makeKitRepo,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { create } from "../create.js";
import type { CreateOptions } from "../create.js";

// WHY: tests spawn git or build projects through subprocesses; on a loaded runner that passes the default 5 s,
// so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const COMMIT_COMMAND =
  "git commit -q --no-verify -m chore: initial commit from GatoJS v0.1.0";
const SECRET_LINE = /^BETTER_AUTH_SECRET=([A-Za-z0-9_-]{43})$/m;

let kit: string;
let tmp: string;
let logs: string[];
let runner: ReturnType<typeof vi.fn<Runner>>;

function checkedValues(choices: SelectChoice[]): string[] {
  return choices
    .filter((choice) => choice.checked)
    .map((choice) => choice.value);
}

function scriptedPrompter(
  asks: string[],
  confirms: boolean[] = [],
  selects: string[][] = [],
) {
  const questions: {
    question: string;
    fallback?: string | boolean;
    choices?: SelectChoice[];
  }[] = [];
  const selections: { question: string; choices: SelectChoice[] }[] = [];
  const pendingAsks = [...asks];
  const pendingConfirms = [...confirms];
  const pendingSelects = [...selects];
  const prompter = {
    choose: vi.fn(async (question: string, choices: SelectChoice[]) => {
      questions.push({ question, choices });
      selections.push({ question, choices });
      return pendingSelects.shift()?.[0] ?? choices[0]?.value;
    }),
    select: vi.fn(async (question: string, choices: SelectChoice[]) => {
      questions.push({ question, choices });
      selections.push({ question, choices });
      return pendingSelects.shift() ?? checkedValues(choices);
    }),
    ask: vi.fn(async (question: string, fallback: string) => {
      questions.push({ question, fallback });
      return pendingAsks.shift() ?? fallback;
    }),
    confirm: vi.fn(async (question: string, fallback: boolean) => {
      questions.push({ question, fallback });
      return pendingConfirms.shift() ?? fallback;
    }),
  } as Prompter;
  return { prompter, questions, selections };
}

function opts(overrides: Partial<CreateOptions> = {}): CreateOptions {
  return {
    target: join(tmp, "acme-shop"),
    kitDir: kit,
    modules: [],
    locales: null,
    defaultLocale: null,
    title: null,
    adminEmail: null,
    yes: false,
    setup: false,
    install: false,
    git: false,
    cliSource: null,
    cliDependency: null,
    runner,
    prompter: scriptedPrompter([]).prompter,
    log: (line) => logs.push(line),
    ...overrides,
  };
}

function commands(): string[] {
  return runner.mock.calls.map(([command, args]) =>
    [command, ...args].join(" "),
  );
}

async function messageOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected a rejection");
}

async function read(dir: string, path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

beforeEach(async () => {
  kit = await makeKitRepo("source");
  tmp = await makeTempDir();
  logs = [];
  runner = vi.fn<Runner>(async () => {});
});

afterEach(async () => {
  await removeTempDirs();
});

describe("create: składanie projektu", () => {
  it.skipIf(process.platform === "win32")(
    "plik .env ma uprawnienia tylko dla właściciela",
    async () => {
      const dir = join(tmp, "acme-shop");
      await create(opts({ target: dir, yes: true }));
      expect((await stat(join(dir, ".env"))).mode & 0o777).toBe(0o600);
    },
  );

  it("składa core + demo bez plików kit-only, z placeholderami i hashami", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    expect(existsSync(join(dir, "docs"))).toBe(false);
    expect(existsSync(join(dir, "kit"))).toBe(false);
    expect(await read(dir, "src/shared/config/project.ts")).toContain(
      '"Acme Shop"',
    );
    expect(await read(dir, "src/modules.data.generated.ts")).toContain(
      "@/features/demo/module",
    );
    expect(await read(dir, "src/server-registry.generated.ts")).toContain(
      "@/features/demo/module",
    );
    expect(await read(dir, ".env.example")).toContain(
      "DEMO_TOKEN=acme-shop_demo_",
    );
    const state = await readState(dir);
    expect(Object.keys(state.modules)).toEqual(["core", "demo"]);
    expect(state.modules["demo"]?.files["src/features/demo/module.ts"]).toMatch(
      /^[0-9a-f]{64}$/,
    );
    expect(JSON.parse(await read(dir, "package.json"))).toMatchObject({
      name: "acme-shop",
      dependencies: { "left-pad": "^1.3.0" },
    });
    expect(await read(dir, ".env")).not.toContain("change-me");
  });

  it("zwraca katalog projektu i listę modułów z zależnościami", async () => {
    const dir = join(tmp, "acme-shop");
    const result = await create(
      opts({ target: dir, modules: ["needs-demo"], yes: true }),
    );
    expect(result).toEqual({
      projectDir: dir,
      modules: ["core", "demo", "needs-demo"],
    });
  });

  it("zapisuje .gato/state.json z wersją kitu, repo, projektem, językami i pustymi projectModules", async () => {
    const dir = join(tmp, "acme-shop");
    await create(
      opts({ target: dir, modules: ["demo"], locales: ["pl"], yes: true }),
    );
    const state = await readState(dir);
    expect(state.kitVersion).toBe("0.1.0");
    expect(state.kitRepo).toBe("https://github.com/webamigos/wa-kit.git");
    expect(state.project).toEqual({ name: "Acme Shop", slug: "acme-shop" });
    expect(state.locales).toEqual(["pl"]);
    expect(state.projectModules).toEqual({});
    expect(state.modules["core"]?.version).toBe("0.2.0");
    expect(state.modules["demo"]?.version).toBe("0.3.0");
  });

  it("without locales in the options --yes creates an English-only project", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    expect((await readState(dir)).locales).toEqual(["en"]);
    expect(await read(dir, "src/i18n/locales.generated.ts")).toContain(
      'export const locales = ["en"] as const;',
    );
  });

  it("wybrane języki trafiają do pliku locales.generated.ts", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, locales: ["pl"], yes: true }));
    expect(await read(dir, "src/i18n/locales.generated.ts")).toContain(
      'export const locales = ["pl"] as const;',
    );
  });

  it("zapisuje hashe plików modułów: zwykłe sha256, placeholdery, regiony i managed", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    const state = await readState(dir);
    expect(state.modules["demo"]?.files["src/features/demo/module.ts"]).toBe(
      "78ab707c1774809aed2547ae01451c9707017083c23b6383f6199d0d4c22863b",
    );
    const coreFiles = state.modules["core"]?.files ?? {};
    expect(coreFiles["src/shared/config/project.ts"]).toBe(
      "d5a1b6805846b5c0de242d422f168eb365f7f17de2c38b3320675df2b6f78d67",
    );
    expect(coreFiles[".env.example"]).toBe(
      "90e371ba95b89d81b702b8d2b4fa6bc4567544b92c321e82b1d72a91b71f6ad3",
    );
    expect(coreFiles["package.json"]).toBe("managed");
    expect(coreFiles["package-lock.json"]).toBe("managed");
  });

  it("w files modułów są tylko pliki modułu, bez kit-only i generowanych", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    const state = await readState(dir);
    expect(Object.keys(state.modules["core"]?.files ?? {}).sort()).toEqual([
      ".env.example",
      ".gato/bin/gato.mjs",
      "docker-compose.yml",
      "package-lock.json",
      "package.json",
      "prisma/schema/auth.prisma",
      "prisma/schema/organizations.prisma",
      "src/app/messages/en.json",
      "src/app/messages/pl.json",
      "src/features/auth/module.ts",
      "src/i18n/config.ts",
      "src/shared/config/project.ts",
    ]);
    expect(Object.keys(state.modules["demo"]?.files ?? {}).sort()).toEqual([
      "src/features/demo/compose.yml",
      "src/features/demo/env.ts",
      "src/features/demo/i18n/pl.json",
      "src/features/demo/module.ts",
    ]);
  });

  it("nie kopiuje wygenerowanego pliku z kitu: rejestr jest odtworzony przez generate", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    expect(await read(dir, "src/modules.generated.ts")).not.toContain("stale");
  });

  it("podmienia placeholdery w plikach z placeholderFiles i zostawia pozostałe", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    expect(await read(dir, "docker-compose.yml")).toContain("name: acme-shop");
    expect(await read(dir, ".env.example")).toContain(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/acme_shop",
    );
    expect(await read(dir, "src/features/auth/module.ts")).toBe(
      'export default { key: "auth" };\n',
    );
  });

  it("własny tytuł trafia do project.ts i kit.json, slug zostaje z nazwy katalogu", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, title: "Sklep Acme", yes: true }));
    expect(await read(dir, "src/shared/config/project.ts")).toContain(
      '"Sklep Acme"',
    );
    expect((await readState(dir)).project).toEqual({
      name: "Sklep Acme",
      slug: "acme-shop",
    });
  });

  it("generate uwzględnia wybrane moduły: relacje, compose i rejestr", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    expect(await read(dir, "prisma/schema/auth.prisma")).toContain(
      "demos Demo[]",
    );
    expect(await read(dir, "docker-compose.yml")).toContain(
      "  demo:\n    image: demo:latest",
    );
  });

  it("bez modułów: brak zależności demo, relacji i usługi, a drugie generate bez zmian", async () => {
    const dir = join(tmp, "core-only");
    await create(opts({ target: dir, modules: [], yes: true }));
    expect(JSON.parse(await read(dir, "package.json")).dependencies).toEqual({
      zod: "^4.3.6",
    });
    expect(await read(dir, "prisma/schema/auth.prisma")).not.toContain("Demo");
    expect(await read(dir, "docker-compose.yml")).not.toContain("demo:");
    expect(existsSync(join(dir, "src/features/demo"))).toBe(false);
    expect((await generate(dir)).changed).toEqual([]);
  });

  it("z --yes i modules null składa tylko core", async () => {
    const dir = join(tmp, "core-only");
    await create(opts({ target: dir, modules: null, yes: true }));
    expect(Object.keys((await readState(dir)).modules)).toEqual(["core"]);
  });

  it("nieznany moduł kończy się błędem i nie zostawia katalogu", async () => {
    const dir = join(tmp, "acme-shop");
    await expect(
      create(opts({ target: dir, modules: ["nope"], yes: true })),
    ).rejects.toThrow("Unknown module: nope");
    expect(existsSync(dir)).toBe(false);
  });

  it("a kitDir with neither gato/gato.json nor gato/gato.json is rejected as not a GatoJS checkout", async () => {
    const emptyKit = await makeTempDir();
    await expect(
      messageOf(create(opts({ kitDir: emptyKit, yes: true }))),
    ).resolves.toBe(`${emptyKit} is not a GatoJS checkout (no gato/gato.json)`);
    expect(existsSync(join(tmp, "acme-shop"))).toBe(false);
  });

  it("a kitDir that does not exist is rejected with the --source path", async () => {
    const missingKit = join(tmp, "no-such-kit");
    await expect(
      messageOf(create(opts({ kitDir: missingKit, yes: true }))),
    ).resolves.toBe(`--source: ${missingKit} does not exist`);
    expect(existsSync(join(tmp, "acme-shop"))).toBe(false);
  });

  it.each([
    ["missing", false],
    ["without gato/gato.json", true],
  ])(
    "a bad kitDir (%s) fails before any question or command",
    async (_case, exists) => {
      const badKit = join(tmp, "bad-kit");
      if (exists) await mkdir(badKit);
      const { prompter, questions } = scriptedPrompter([]);
      await expect(
        create(
          opts({
            kitDir: badKit,
            modules: null,
            install: true,
            git: true,
            prompter,
          }),
        ),
      ).rejects.toThrow(badKit);
      expect(questions).toEqual([]);
      expect(runner).not.toHaveBeenCalled();
      expect(existsSync(join(tmp, "acme-shop"))).toBe(false);
    },
  );

  it("a non-empty target is reported before a missing kitDir", async () => {
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await writeFile(join(dir, "x.txt"), "x");
    await expect(
      create(
        opts({ target: dir, kitDir: join(tmp, "no-such-kit"), yes: true }),
      ),
    ).rejects.toThrow(`Directory ${dir} exists and is not empty`);
  });

  it("a bad project name is reported before a missing kitDir", async () => {
    await expect(
      create(
        opts({
          target: join(tmp, "Zla Nazwa"),
          kitDir: join(tmp, "no-such-kit"),
          yes: true,
        }),
      ),
    ).rejects.toThrow("Project name");
  });
});

describe("create: package-lock.json", () => {
  const TOOL_LOCK = {
    name: "gato-project",
    version: "9.9.9",
    lockfileVersion: 3,
    requires: true,
    packages: {
      "": {
        name: "gato-project",
        version: "9.9.9",
        workspaces: ["packages/*"],
        dependencies: { zod: "^4.3.6" },
      },
      "node_modules/@gatojs/env": { resolved: "packages/env", link: true },
      "node_modules/create-gato-app": {
        resolved: "packages/create-gato-app",
        link: true,
      },
      "node_modules/gato-cli": { resolved: "packages/gato-cli", link: true },
      "node_modules/zod": {
        version: "4.3.6",
        resolved: "https://registry.npmjs.org/zod/-/zod-4.3.6.tgz",
        integrity: "sha512-zod",
      },
      "packages/create-gato-app": { version: "0.1.0" },
      "packages/create-gato-app/node_modules/globals": { version: "17.14.0" },
      "packages/env": { name: "@gatojs/env", version: "0.1.0" },
      "packages/gato-cli": { version: "0.2.1" },
    },
  };

  async function addToolWorkspacesToKit(): Promise<void> {
    await writeFile(
      join(kit, "package-lock.json"),
      `${JSON.stringify(TOOL_LOCK, null, 2)}\n`,
    );
    const configPath = join(kit, "gato/gato.json");
    const config = JSON.parse(await readFile(configPath, "utf8")) as {
      gatoOnly: string[];
    };
    config.gatoOnly.push("packages/gato-cli/**", "packages/create-gato-app/**");
    await writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);
    for (const workspace of ["gato-cli", "create-gato-app"]) {
      await mkdir(join(kit, "packages", workspace), { recursive: true });
      await writeFile(
        join(kit, "packages", workspace, "package.json"),
        `{"name":"${workspace}"}\n`,
      );
    }
    await promisify(execFile)("git", ["-C", kit, "add", "-A"]);
  }

  it("the project lock has no tool workspace entries and is named after the project", async () => {
    await addToolWorkspacesToKit();
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    const lock = JSON.parse(await read(dir, "package-lock.json")) as {
      name: string;
      packages: Record<string, { name?: string; version?: string }>;
    };
    expect(lock.name).toBe("acme-shop");
    expect(lock.packages[""]?.name).toBe("acme-shop");
    expect(lock.packages[""]?.version).toBe("0.1.0");
    expect(Object.keys(lock.packages)).toEqual([
      "",
      "node_modules/@gatojs/env",
      "node_modules/zod",
      "packages/env",
    ]);
    expect(existsSync(join(dir, "packages/gato-cli"))).toBe(false);
  });

  it("the lock stays managed in .gato/state.json", async () => {
    await addToolWorkspacesToKit();
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    expect(
      (await readState(dir)).modules["core"]?.files["package-lock.json"],
    ).toBe("managed");
  });

  it("the fixture kit lock without workspaces gets only the project name", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    expect(await read(dir, "package-lock.json")).toBe(
      '{\n  "name": "acme-shop",\n  "lockfileVersion": 3,\n  "packages": {}\n}\n',
    );
  });
});

describe("create: .env", () => {
  it("BETTER_AUTH_SECRET ma 43 znaki base64url i nie zawiera change-me", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    const env = await read(dir, ".env");
    expect(env).toMatch(SECRET_LINE);
    expect(env.match(/BETTER_AUTH_SECRET=/g)).toHaveLength(1);
    expect(env).not.toContain("change-me");
  });

  it("dwa wywołania create dają różne sekrety", async () => {
    const first = join(tmp, "first-app");
    const second = join(tmp, "second-app");
    await create(opts({ target: first, yes: true }));
    await create(opts({ target: second, yes: true }));
    const firstSecret = SECRET_LINE.exec(await read(first, ".env"))?.[1];
    const secondSecret = SECRET_LINE.exec(await read(second, ".env"))?.[1];
    expect(firstSecret).toHaveLength(43);
    expect(secondSecret).toHaveLength(43);
    expect(firstSecret).not.toBe(secondSecret);
  });

  it("zachowuje pozostałe linie .env.example z podmienionymi placeholderami", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    expect(await read(dir, ".env")).toContain(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/acme_shop\n",
    );
  });

  it("z adminEmail zapisuje ADMIN_EMAIL=a@x.pl", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, adminEmail: "a@x.pl", yes: true }));
    const env = await read(dir, ".env");
    expect(env).toMatch(/^ADMIN_EMAIL=a@x\.pl$/m);
    expect(env.match(/ADMIN_EMAIL=/g)).toHaveLength(1);
  });

  it("bez adminEmail ADMIN_EMAIL zostaje pusty", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    const env = await read(dir, ".env");
    expect(env).toMatch(/^ADMIN_EMAIL=$/m);
  });

  it(".env.example w projekcie nie zawiera sekretu ani adminEmail", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, adminEmail: "a@x.pl", yes: true }));
    const example = await read(dir, ".env.example");
    expect(example).toContain("change-me");
    expect(example).not.toContain("a@x.pl");
  });
});

describe("create: generowane sekrety modułów", () => {
  const DEMO_SECRET_LINE = /^DEMO_SECRET=([A-Za-z0-9_-]{86})$/m;

  it("demo: DEMO_SECRET ma 86 znaków base64url zamiast wartości przykładowej", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    const env = await read(dir, ".env");
    expect(env).toMatch(DEMO_SECRET_LINE);
    expect(env.match(/^DEMO_SECRET=/gm)).toHaveLength(1);
    expect(env).not.toContain("demo-secret-example");
  });

  it("demo: DEMO_TOKEN bez generate zachowuje wartość przykładową", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    expect(await read(dir, ".env")).toMatch(/^DEMO_TOKEN=acme-shop_demo_$/m);
  });

  it("demo: BETTER_AUTH_SECRET nadal jest jedną linią z 43 znakami", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    const env = await read(dir, ".env");
    expect(env).toMatch(SECRET_LINE);
    expect(env.match(/BETTER_AUTH_SECRET=/g)).toHaveLength(1);
  });

  it("demo: .env.example w projekcie zostaje z wartością przykładową", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: ["demo"], yes: true }));
    expect(await read(dir, ".env.example")).toMatch(
      /^DEMO_SECRET=demo-secret-example$/m,
    );
  });

  it("dwa wywołania create z demo dają różne DEMO_SECRET", async () => {
    const first = join(tmp, "first-app");
    const second = join(tmp, "second-app");
    await create(opts({ target: first, modules: ["demo"], yes: true }));
    await create(opts({ target: second, modules: ["demo"], yes: true }));
    const firstSecret = DEMO_SECRET_LINE.exec(await read(first, ".env"))?.[1];
    const secondSecret = DEMO_SECRET_LINE.exec(await read(second, ".env"))?.[1];
    expect(firstSecret).toHaveLength(86);
    expect(secondSecret).toHaveLength(86);
    expect(firstSecret).not.toBe(secondSecret);
  });

  it("bez demo .env nie ma DEMO_SECRET", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, modules: [], yes: true }));
    expect(await read(dir, ".env")).not.toContain("DEMO_SECRET");
  });
});

describe("create: katalog docelowy", () => {
  it("niepusty katalog → błąd, istniejące pliki nietknięte", async () => {
    const dir = join(tmp, "zajety");
    await mkdir(dir);
    await writeFile(join(dir, "x.txt"), "x");
    await expect(create(opts({ target: dir, yes: true }))).rejects.toThrow(
      `Directory ${dir} exists and is not empty`,
    );
    expect(await readdir(dir)).toEqual(["x.txt"]);
  });

  it("niepusty katalog z kolidującym plikiem nie jest nadpisany", async () => {
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await writeFile(join(dir, "package.json"), "moje");
    await expect(create(opts({ target: dir, yes: true }))).rejects.toThrow(
      "exists and is not empty",
    );
    expect(await read(dir, "package.json")).toBe("moje");
    expect(await readdir(dir)).toEqual(["package.json"]);
  });

  it("niepusty katalog z ukrytym plikiem też jest odrzucony", async () => {
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await writeFile(join(dir, ".hidden"), "x");
    await expect(create(opts({ target: dir, yes: true }))).rejects.toThrow(
      "exists and is not empty",
    );
    expect(await readdir(dir)).toEqual([".hidden"]);
  });

  it("niepusty katalog: żadne polecenie runnera ani pytanie nie padają", async () => {
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await writeFile(join(dir, "x.txt"), "x");
    const { prompter } = scriptedPrompter([]);
    await expect(
      create(
        opts({
          target: dir,
          install: true,
          git: true,
          modules: null,
          prompter,
        }),
      ),
    ).rejects.toThrow("exists and is not empty");
    expect(runner).not.toHaveBeenCalled();
    expect(prompter.ask).not.toHaveBeenCalled();
    expect(prompter.select).not.toHaveBeenCalled();
  });

  it("istniejący pusty katalog → sukces", async () => {
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await create(opts({ target: dir, yes: true }));
    expect(existsSync(join(dir, ".gato/state.json"))).toBe(true);
  });

  it("zła nazwa → błąd Project name i katalog nie powstaje", async () => {
    await expect(
      create(opts({ target: join(tmp, "Zla Nazwa"), yes: true })),
    ).rejects.toThrow("Project name");
    expect(existsSync(join(tmp, "Zla Nazwa"))).toBe(false);
  });

  it("zła nazwa kończy się błędem przed pytaniami i poleceniami", async () => {
    const { prompter } = scriptedPrompter([]);
    await expect(
      create(
        opts({
          target: join(tmp, "Zla Nazwa"),
          modules: null,
          install: true,
          git: true,
          prompter,
        }),
      ),
    ).rejects.toThrow("Project name");
    expect(prompter.ask).not.toHaveBeenCalled();
    expect(prompter.select).not.toHaveBeenCalled();
    expect(runner).not.toHaveBeenCalled();
  });
});

describe("create: błąd podczas składania", () => {
  async function breakEnvRegion(): Promise<void> {
    await writeFile(
      join(kit, ".env.example"),
      "DATABASE_URL=x\n# gato:modules:start\n",
    );
  }

  it("usuwa katalog utworzony przez create i zostawia sąsiadów", async () => {
    await breakEnvRegion();
    await writeFile(join(tmp, "sasiad.txt"), "s");
    const dir = join(tmp, "acme-shop");
    await expect(create(opts({ target: dir, yes: true }))).rejects.toThrow(
      "malformed region gato:modules",
    );
    expect(existsSync(dir)).toBe(false);
    expect(await readdir(tmp)).toContain("sasiad.txt");
  });

  it("katalog, który istniał, zostaje i jest pusty", async () => {
    await breakEnvRegion();
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await expect(create(opts({ target: dir, yes: true }))).rejects.toThrow(
      "malformed region gato:modules",
    );
    expect(existsSync(dir)).toBe(true);
    expect(await readdir(dir)).toEqual([]);
  });

  it("po błędzie nie uruchamia żadnych poleceń", async () => {
    await breakEnvRegion();
    await expect(
      create(opts({ yes: true, install: true, git: true, setup: true })),
    ).rejects.toThrow("malformed region gato:modules");
    expect(runner).not.toHaveBeenCalled();
  });
});

describe("create: kitFormat and seed files", () => {
  async function editKitConfig(
    edit: (json: Record<string, unknown>) => void,
  ): Promise<void> {
    const configPath = join(kit, "gato/gato.json");
    const json = JSON.parse(await readFile(configPath, "utf8")) as Record<
      string,
      unknown
    >;
    edit(json);
    await writeFile(configPath, `${JSON.stringify(json, null, 2)}\n`);
  }

  async function writeGatoConfigWithFormat(gatoFormat: number): Promise<void> {
    await editKitConfig((json) => {
      json.gatoFormat = gatoFormat;
    });
  }

  it("writes gatoFormat 13 of the fixture source into .gato/state.json after gatoRepo", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    const raw = JSON.parse(await read(dir, ".gato/state.json")) as Record<
      string,
      unknown
    >;
    expect(raw.gatoFormat).toBe(13);
    expect(Object.keys(raw).slice(0, 3)).toEqual([
      "gatoVersion",
      "gatoRepo",
      "gatoFormat",
    ]);
    expect((await readState(dir)).kitFormat).toBe(13);
  });

  it("writes an empty ejected map into .gato/state.json of a new project", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    const raw = JSON.parse(await read(dir, ".gato/state.json")) as Record<
      string,
      unknown
    >;
    expect(raw.ejected).toEqual({});
  });

  it("a source with gatoFormat 99 stops with the update gato-cli message and creates no directory", async () => {
    await writeGatoConfigWithFormat(99);
    const dir = join(tmp, "acme-shop");
    await expect(
      messageOf(create(opts({ target: dir, yes: true, install: true }))),
    ).resolves.toBe(
      "This project uses GatoJS format 99; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
    expect(existsSync(dir)).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  it("a source with gatoFormat 99 leaves an existing empty target empty", async () => {
    await writeGatoConfigWithFormat(99);
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await expect(create(opts({ target: dir, yes: true }))).rejects.toThrow(
      "This project uses GatoJS format 99; update gato-cli",
    );
    expect(await readdir(dir)).toEqual([]);
  });

  it("an interactive create from a source with gatoFormat 99 stops before any question or log line", async () => {
    await writeGatoConfigWithFormat(99);
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter([]);
    await expect(
      messageOf(create(opts({ target: dir, modules: null, prompter }))),
    ).resolves.toBe(
      "This project uses GatoJS format 99; update gato-cli (npm i -D gato-cli@latest) or run: npx --yes gato-cli@latest update <version>",
    );
    expect(prompter.ask).not.toHaveBeenCalled();
    expect(prompter.select).not.toHaveBeenCalled();
    expect(logs).toEqual([]);
    expect(existsSync(dir)).toBe(false);
  });

  it("records a file from seedFiles with the hash seed and copies its content", async () => {
    await editKitConfig((json) => {
      json.seedFiles = ["src/i18n/config.ts"];
    });
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    const coreFiles = (await readState(dir)).modules["core"]?.files ?? {};
    expect(coreFiles["src/i18n/config.ts"]).toBe("seed");
    expect(coreFiles["src/features/auth/module.ts"]).toMatch(/^[0-9a-f]{64}$/);
    expect(await read(dir, "src/i18n/config.ts")).toBe(
      'export type Locale = "pl" | "en";\n',
    );
  });

  it("a file in both managedFiles and seedFiles is recorded as managed", async () => {
    await editKitConfig((json) => {
      json.seedFiles = ["package.json"];
    });
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true }));
    expect((await readState(dir)).modules["core"]?.files["package.json"]).toBe(
      "managed",
    );
  });
});

describe("create: polecenia", () => {
  it("bez install i git nie woła runnera", async () => {
    await create(opts({ yes: true }));
    expect(runner).not.toHaveBeenCalled();
  });

  it("install + git bez setup: git init przed npm install, potem commit", async () => {
    await create(opts({ yes: true, install: true, git: true }));
    expect(commands()).toEqual([
      "git init -q",
      "npm install",
      "git add -A",
      COMMIT_COMMAND,
    ]);
  });

  it("tylko install: samo npm install", async () => {
    await create(opts({ yes: true, install: true, git: false }));
    expect(commands()).toEqual(["npm install"]);
  });

  it("git without install only initialises the repository and does not commit", async () => {
    await create(opts({ yes: true, install: false, git: true }));
    expect(commands()).toEqual(["git init -q"]);
  });

  it("wszystkie polecenia idą w katalogu projektu", async () => {
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        yes: true,
        install: true,
        git: true,
        setup: true,
        adminEmail: "a@x.pl",
      }),
    );
    expect(runner.mock.calls.length).toBe(7);
    expect(runner.mock.calls.map(([, , cwd]) => cwd)).toEqual(
      Array(7).fill(dir),
    );
  });

  it("install + git + setup: komendy w kolejności", async () => {
    await create(
      opts({
        target: join(tmp, "full"),
        yes: true,
        install: true,
        git: true,
        setup: true,
        adminEmail: "a@x.pl",
      }),
    );
    expect(commands()).toEqual([
      "git init -q",
      "npm install",
      "git add -A",
      COMMIT_COMMAND,
      "docker compose up -d --wait",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email a@x.pl",
    ]);
  });

  it("setup bez adminEmail pomija admin:create", async () => {
    await create(opts({ yes: true, install: true, git: true, setup: true }));
    expect(commands()).toEqual([
      "git init -q",
      "npm install",
      "git add -A",
      COMMIT_COMMAND,
      "docker compose up -d --wait",
      "npx prisma migrate dev --name init",
    ]);
  });

  it("bez flagi setup nie uruchamia bazy, migracji ani admin:create", async () => {
    await create(
      opts({
        yes: true,
        install: true,
        git: true,
        setup: false,
        adminEmail: "a@x.pl",
      }),
    );
    expect(commands().join("\n")).not.toMatch(/docker|prisma|admin:create/);
  });

  it("npm install pada → komunikat z instrukcją, kit.json zapisany, katalog zostaje", async () => {
    runner.mockRejectedValueOnce(new Error("npm install exited with code 1"));
    const dir = join(tmp, "broken-install");
    await expect(
      create(opts({ target: dir, yes: true, install: true })),
    ).rejects.toThrow(
      `Project created at ${dir}, but npm install failed. Run: cd ${dir} && npm install`,
    );
    expect(existsSync(join(dir, ".gato/state.json"))).toBe(true);
    expect(existsSync(join(dir, ".env"))).toBe(true);
  });

  it("npm install pada → nie ma commita ani setupu", async () => {
    runner.mockImplementation(async (command, args) => {
      if (command === "npm" && args[0] === "install") {
        throw new Error("npm install exited with code 1");
      }
    });
    await expect(
      create(opts({ yes: true, install: true, git: true, setup: true })),
    ).rejects.toThrow("Run: cd");
    expect(commands()).toEqual(["git init -q", "npm install"]);
  });

  it("git commit pada → log z ostrzeżeniem i create kończy się sukcesem", async () => {
    runner.mockImplementation(async (_command, args) => {
      if (args[0] === "commit") throw new Error("boom");
    });
    const dir = join(tmp, "acme-shop");
    const result = await create(
      opts({ target: dir, yes: true, install: true, git: true }),
    );
    expect(result.projectDir).toBe(dir);
    expect(logs).toContain(
      "Warning: no commit created (boom). Configure git and commit by hand.",
    );
  });

  it("git commit pada → setup nadal się wykonuje", async () => {
    runner.mockImplementation(async (_command, args) => {
      if (args[0] === "commit") throw new Error("boom");
    });
    await create(opts({ yes: true, install: true, git: true, setup: true }));
    expect(commands().slice(-2)).toEqual([
      "docker compose up -d --wait",
      "npx prisma migrate dev --name init",
    ]);
  });

  it("udany commit nie loguje ostrzeżenia", async () => {
    await create(opts({ yes: true, install: true, git: true }));
    expect(logs.join("\n")).not.toContain("no commit created");
  });

  it.each([
    ["nieistniejący", false],
    ["pusty", true],
  ])(
    "plik z pytań w katalogu (%s) przerywa create bez zapisu i kasowania",
    async (_nazwa, istniejacy) => {
      const dir = join(tmp, "acme-shop");
      if (istniejacy) await mkdir(dir);
      const prompter: Prompter = {
        ask: vi.fn(async (_question: string, fallback: string) => {
          await mkdir(dir, { recursive: true });
          await writeFile(join(dir, "obcy.txt"), "cudze");
          return fallback;
        }),
        confirm: vi.fn(
          async (_question: string, fallback: boolean) => fallback,
        ),
        select: vi.fn(async (_question: string, choices: SelectChoice[]) =>
          checkedValues(choices),
        ),
      };
      await expect(
        create(opts({ target: dir, modules: null, prompter })),
      ).rejects.toThrow(`Directory ${dir} exists and is not empty`);
      expect(await readdir(dir)).toEqual(["obcy.txt"]);
      expect(await read(dir, "obcy.txt")).toBe("cudze");
      expect(runner).not.toHaveBeenCalled();
    },
  );
});

const MODULE_CHOICES = [
  { value: "demo", label: "demo — Demo fixture" },
  { value: "needs-demo", label: "needs-demo — Needs demo fixture" },
];
const OTHER_LOCALES_QUESTION =
  "Other language codes (comma separated, empty = none)";

function checkedLocales(choices: SelectChoice[] | undefined) {
  return (choices ?? []).map((choice) => [
    choice.value,
    choice.checked === true,
  ]);
}

describe("create: pytania", () => {
  it("wybór demo, pl, Acme, pusty email i brak setupu składają projekt", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter(
      ["", "Acme", ""],
      [false],
      [["demo"], ["pl"]],
    );
    await create(opts({ target: dir, modules: null, install: true, prompter }));
    const state = await readState(dir);
    expect(Object.keys(state.modules)).toEqual(["core", "demo"]);
    expect(state.locales).toEqual(["pl"]);
    expect(state.project.name).toBe("Acme");
    expect(await read(dir, ".env")).toMatch(/^ADMIN_EMAIL=$/m);
    expect(commands()).toEqual(["npm install"]);
  });

  it("pyta w kolejności: moduły, języki, nazwa, email, setup, z domyślnymi wartościami", async () => {
    const { prompter, questions } = scriptedPrompter([], []);
    await create(opts({ modules: null, install: true, prompter }));
    expect(checkedLocales(questions[1]?.choices)).toEqual([
      ["en", true],
      ["pl", false],
    ]);
    expect(
      questions.map(({ question, fallback }) => ({ question, fallback })),
    ).toEqual([
      { question: "Modules", fallback: undefined },
      { question: "Languages", fallback: undefined },
      { question: OTHER_LOCALES_QUESTION, fallback: "" },
      { question: "Display name", fallback: "Acme Shop" },
      { question: "Admin email (empty = skip)", fallback: "" },
      {
        question:
          "Start the database, run migrations and admin:create now? [y/N]",
        fallback: false,
      },
    ]);
  });

  it("lista modułów zawiera moduły kitu z opisami, bez core, niezaznaczone", async () => {
    const { prompter, selections } = scriptedPrompter([]);
    await create(opts({ modules: null, prompter }));
    expect(selections[0]).toEqual({
      question: "Modules",
      choices: MODULE_CHOICES,
    });
  });

  it("the language list offers the shipped locales with only en preselected", async () => {
    const { prompter, selections } = scriptedPrompter([]);
    await create(opts({ modules: null, prompter }));
    expect(selections[1]?.question).toBe("Languages");
    expect(checkedLocales(selections[1]?.choices)).toEqual([
      ["en", true],
      ["pl", false],
    ]);
  });

  it("wybór samego needs-demo dociąga zależność demo", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter([], [], [["needs-demo"]]);
    await create(opts({ target: dir, modules: null, prompter }));
    expect(Object.keys((await readState(dir)).modules)).toEqual([
      "core",
      "demo",
      "needs-demo",
    ]);
  });

  it("pusty wybór modułów oznacza żaden moduł poza core", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter([], [], [[]]);
    await create(opts({ target: dir, modules: null, prompter }));
    expect(Object.keys((await readState(dir)).modules)).toEqual(["core"]);
  });

  it("kit bez modułów poza core nie pyta o moduły i składa projekt z samym core", async () => {
    await promisify(execFile)("git", [
      "-C",
      kit,
      "rm",
      "-qf",
      "gato/modules/demo.json",
      "gato/modules/needs-demo.json",
    ]);
    const dir = join(tmp, "acme-shop");
    const { prompter, selections } = scriptedPrompter([]);
    await create(opts({ target: dir, modules: null, prompter }));
    expect(selections.map((selection) => selection.question)).toEqual([
      "Languages",
    ]);
    expect(Object.keys((await readState(dir)).modules)).toEqual(["core"]);
  });

  it("wybór samego pl zapisuje języki [pl]", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter([], [], [[], ["pl"]]);
    await create(opts({ target: dir, modules: null, prompter }));
    expect((await readState(dir)).locales).toEqual(["pl"]);
  });

  it("wybór pl i en zapisuje języki [pl, en]", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter([], [], [[], ["pl", "en"]]);
    await create(opts({ target: dir, modules: null, prompter }));
    expect((await readState(dir)).locales).toEqual(["pl", "en"]);
  });

  it("odpowiedź z emailem trafia do .env", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter(["", "Acme", "b@x.pl"]);
    await create(opts({ target: dir, modules: null, prompter }));
    expect(await read(dir, ".env")).toMatch(/^ADMIN_EMAIL=b@x\.pl$/m);
  });

  it("choosing English without Polish is accepted", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter } = scriptedPrompter([], [], [[], ["en"]]);
    await create(opts({ target: dir, modules: null, prompter }));
    expect((await readState(dir)).locales).toEqual(["en"]);
  });

  it("an invalid other language code fails validation without asking again or creating the directory", async () => {
    const dir = join(tmp, "acme-shop");
    const { prompter, questions } = scriptedPrompter(["EN"], [], [[], ["pl"]]);
    await expect(
      create(opts({ target: dir, modules: null, prompter })),
    ).rejects.toThrow('invalid locale "EN": use "en"');
    expect(questions).toHaveLength(3);
    expect(existsSync(dir)).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  it("ask is used for other language codes, the name and the email, not for modules or languages", async () => {
    const { prompter } = scriptedPrompter([]);
    await create(opts({ modules: null, prompter }));
    expect(
      vi.mocked(prompter.ask).mock.calls.map(([question]) => question),
    ).toEqual([
      OTHER_LOCALES_QUESTION,
      "Display name",
      "Admin email (empty = skip)",
    ]);
  });

  it("z podanymi modułami lista pojawia się tylko dla języków", async () => {
    const { prompter, selections } = scriptedPrompter([]);
    await create(opts({ modules: ["demo"], prompter }));
    expect(selections.map(({ question }) => question)).toEqual(["Languages"]);
  });

  it("z podanymi językami lista pojawia się tylko dla modułów", async () => {
    const { prompter, selections } = scriptedPrompter([]);
    await create(opts({ modules: null, locales: ["pl"], prompter }));
    expect(selections.map(({ question }) => question)).toEqual(["Modules"]);
  });

  it("bez install nie pyta o setup, ale pyta o moduły, języki, nazwę i email", async () => {
    const { prompter, questions } = scriptedPrompter([]);
    await create(opts({ modules: null, install: false, prompter }));
    expect(questions.map(({ question }) => question)).toEqual([
      "Modules",
      "Languages",
      OTHER_LOCALES_QUESTION,
      "Display name",
      "Admin email (empty = skip)",
    ]);
    expect(prompter.confirm).not.toHaveBeenCalled();
  });

  it("z install bez yes pyta o setup", async () => {
    const { prompter } = scriptedPrompter([]);
    await create(opts({ modules: [], install: true, prompter }));
    expect(prompter.confirm).toHaveBeenCalledWith(
      "Start the database, run migrations and admin:create now? [y/N]",
      false,
    );
  });

  it("potwierdzenie setupu w pytaniu uruchamia bazę i migrację", async () => {
    const { prompter } = scriptedPrompter([], [true]);
    await create(opts({ install: true, git: false, prompter }));
    expect(commands()).toEqual([
      "npm install",
      "docker compose up -d --wait",
      "npx prisma migrate dev --name init",
    ]);
  });

  it("odmowa setupu w pytaniu nie uruchamia bazy", async () => {
    const { prompter } = scriptedPrompter([], [false]);
    await create(opts({ install: true, git: false, prompter }));
    expect(commands()).toEqual(["npm install"]);
  });

  it.each([true, false])(
    "with --yes and without setup no setup question is asked (install %s)",
    async (install) => {
      const { prompter, questions } = scriptedPrompter([], [true]);
      await create(
        opts({ yes: true, install, git: false, setup: false, prompter }),
      );
      expect(questions).toEqual([]);
      expect(prompter.confirm).not.toHaveBeenCalled();
      expect(commands().join("\n")).not.toMatch(/docker|prisma|admin:create/);
    },
  );

  it("z --yes nie zadaje żadnych pytań", async () => {
    const { prompter } = scriptedPrompter([]);
    await create(opts({ yes: true, modules: null, prompter }));
    expect(prompter.ask).not.toHaveBeenCalled();
    expect(prompter.select).not.toHaveBeenCalled();
    expect(prompter.confirm).not.toHaveBeenCalled();
  });

  it("nie pyta o to, co podano w opcjach, także o setup", async () => {
    const { prompter } = scriptedPrompter([]);
    await create(
      opts({
        modules: ["demo"],
        locales: ["pl"],
        title: "T",
        adminEmail: "a@x.pl",
        setup: true,
        prompter,
      }),
    );
    expect(prompter.ask).not.toHaveBeenCalled();
    expect(prompter.select).not.toHaveBeenCalled();
    expect(prompter.confirm).not.toHaveBeenCalled();
  });

  it("asks only for what is missing: with modules given, languages, other codes, name, email and setup", async () => {
    const { prompter, questions } = scriptedPrompter([]);
    await create(opts({ modules: ["demo"], install: true, prompter }));
    expect(questions.map(({ question }) => question)).toEqual([
      "Languages",
      OTHER_LOCALES_QUESTION,
      "Display name",
      "Admin email (empty = skip)",
      "Start the database, run migrations and admin:create now? [y/N]",
    ]);
  });
});

describe("create: kroki końcowe", () => {
  it("without install, with git: install, commit, database, migration, admin and dev in this order", async () => {
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        yes: true,
        install: false,
        git: true,
        setup: false,
        adminEmail: null,
      }),
    );
    expect(logs).toEqual([
      `cd ${dir}`,
      "npm install",
      'git add -A && git commit -m "chore: initial commit"',
      "docker compose up -d",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email <your-email>",
      "npm run dev",
    ]);
  });

  it("without install and git: the same steps without the commit line", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true, install: false, git: false }));
    expect(logs).toEqual([
      `cd ${dir}`,
      "npm install",
      "docker compose up -d",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email <your-email>",
      "npm run dev",
    ]);
  });

  it("after install and commit without setup: database, migration, admin with the email and dev", async () => {
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        yes: true,
        install: true,
        git: true,
        setup: false,
        adminEmail: "a@x.pl",
      }),
    );
    expect(logs).toEqual([
      `cd ${dir}`,
      "docker compose up -d",
      "npx prisma migrate dev --name init",
      "npm run admin:create -- --email a@x.pl",
      "npm run dev",
    ]);
  });

  it("after a successful setup only cd and npm run dev are left", async () => {
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        yes: true,
        install: true,
        git: true,
        setup: true,
        adminEmail: "a@x.pl",
      }),
    );
    expect(logs).toEqual([`cd ${dir}`, "npm run dev"]);
  });

  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ])(
    "no line mentions twój-email (install %s, git %s)",
    async (install, git) => {
      await create(opts({ yes: true, install, git }));
      expect(logs.join("\n")).not.toContain("twój-email");
    },
  );

  it("bez setup z emailem wypisuje go w kroku admin:create", async () => {
    await create(opts({ yes: true, adminEmail: "a@x.pl" }));
    const joined = logs.join("\n");
    expect(joined).toContain("npm run admin:create -- --email a@x.pl");
    expect(joined).not.toContain("twój-email");
  });

  it("po setup wypisuje tylko cd i npm run dev", async () => {
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        yes: true,
        install: true,
        setup: true,
        adminEmail: "a@x.pl",
      }),
    );
    const joined = logs.join("\n");
    expect(joined).toContain(`cd ${dir}`);
    expect(joined).toContain("npm run dev");
    expect(joined).not.toContain("docker compose up -d");
    expect(joined).not.toContain("prisma migrate");
    expect(joined).not.toContain("admin:create");
  });
});

describe("create: setup failure", () => {
  function failOn(failing: string, message: string): void {
    runner.mockImplementation(async (command) => {
      if (command === failing) throw new Error(message);
    });
  }

  const SETUP_OPTIONS = {
    yes: true,
    install: true,
    git: true,
    setup: true,
  } as const;

  it("the setup error keeps the runner error as its cause", async () => {
    const dockerDown = new Error("docker down");
    runner.mockImplementation(async (command) => {
      if (command === "docker") throw dockerDown;
    });
    const rejection = await create(
      opts({ ...SETUP_OPTIONS, adminEmail: "a@x.pl" }),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    expect(rejection).toBeInstanceOf(Error);
    expect((rejection as Error).cause).toBe(dockerDown);
  });

  it("a docker failure rejects with the steps left to run", async () => {
    failOn("docker", "docker down");
    const dir = join(tmp, "acme-shop");
    await expect(
      messageOf(
        create(opts({ ...SETUP_OPTIONS, target: dir, adminEmail: "a@x.pl" })),
      ),
    ).resolves.toBe(
      `Project created at ${dir}, but the setup failed (docker down). Continue with:\ncd ${dir}\ndocker compose up -d\nnpx prisma migrate dev --name init\nnpm run admin:create -- --email a@x.pl\nnpm run dev`,
    );
  });

  it("without an admin email the admin step names a placeholder", async () => {
    failOn("docker", "docker down");
    const dir = join(tmp, "acme-shop");
    await expect(
      messageOf(create(opts({ ...SETUP_OPTIONS, target: dir }))),
    ).resolves.toBe(
      `Project created at ${dir}, but the setup failed (docker down). Continue with:\ncd ${dir}\ndocker compose up -d\nnpx prisma migrate dev --name init\nnpm run admin:create -- --email <your-email>\nnpm run dev`,
    );
  });

  it("a migration failure rejects with the same steps and its own error", async () => {
    failOn("npx", "migrate failed");
    const dir = join(tmp, "acme-shop");
    await expect(
      messageOf(
        create(opts({ ...SETUP_OPTIONS, target: dir, adminEmail: "a@x.pl" })),
      ),
    ).resolves.toBe(
      `Project created at ${dir}, but the setup failed (migrate failed). Continue with:\ncd ${dir}\ndocker compose up -d\nnpx prisma migrate dev --name init\nnpm run admin:create -- --email a@x.pl\nnpm run dev`,
    );
  });

  it("a setup failure keeps the project, its kit state and the initial commit made before setup", async () => {
    failOn("docker", "docker down");
    const dir = join(tmp, "acme-shop");
    await expect(
      create(opts({ ...SETUP_OPTIONS, target: dir, adminEmail: "a@x.pl" })),
    ).rejects.toThrow("docker down");
    expect(existsSync(join(dir, ".gato/state.json"))).toBe(true);
    expect(existsSync(join(dir, ".env"))).toBe(true);
    expect(commands()).toEqual([
      "git init -q",
      "npm install",
      "git add -A",
      COMMIT_COMMAND,
      "docker compose up -d --wait",
    ]);
  });
});

describe("readlinePrompter", () => {
  let originalIsTTY: boolean | undefined;

  beforeEach(() => {
    originalIsTTY = process.stdin.isTTY;
    process.stdin.isTTY = false;
  });

  afterEach(() => {
    process.stdin.isTTY = originalIsTTY as boolean;
  });

  it("ask bez terminala zgłasza No terminal: use --yes", async () => {
    await expect(readlinePrompter.ask("Pytanie?", "x")).rejects.toThrow(
      "No terminal: use --yes",
    );
  });

  it("confirm bez terminala zgłasza No terminal: use --yes", async () => {
    await expect(readlinePrompter.confirm("Pytanie?", false)).rejects.toThrow(
      "No terminal: use --yes",
    );
  });

  it("create bez terminala i bez modułów w opcjach zgłasza Brak terminala i nie tworzy katalogu", async () => {
    const dir = join(tmp, "acme-shop");
    await expect(
      create(opts({ target: dir, modules: null, prompter: readlinePrompter })),
    ).rejects.toThrow("No terminal: use --yes");
    expect(existsSync(dir)).toBe(false);
  });
});

describe("create: pytania i kotwice linii .env", () => {
  it("asks languages, other language codes, name, admin email and setup", async () => {
    const { prompter, questions } = scriptedPrompter([]);
    await create(opts({ modules: [], install: true, prompter }));
    expect(
      questions
        .slice(0, 5)
        .map(({ question, fallback }) => ({ question, fallback })),
    ).toEqual([
      { question: "Languages", fallback: undefined },
      { question: OTHER_LOCALES_QUESTION, fallback: "" },
      { question: "Display name", fallback: "Acme Shop" },
      { question: "Admin email (empty = skip)", fallback: "" },
      {
        question:
          "Start the database, run migrations and admin:create now? [y/N]",
        fallback: false,
      },
    ]);
  });

  it("podmienia tylko linie zaczynające się od klucza, nie wystąpienia w środku linii", async () => {
    const example = join(kit, ".env.example");
    const original = await readFile(example, "utf8");
    await writeFile(
      example,
      `# kopia: BETTER_AUTH_SECRET=stare\nX_ADMIN_EMAIL=stare\n${original}`,
    );
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        modules: [],
        yes: true,
        adminEmail: "a@x.pl",
      }),
    );
    const env = await read(dir, ".env");
    expect(env).toContain("# kopia: BETTER_AUTH_SECRET=stare\n");
    expect(env).toContain("X_ADMIN_EMAIL=stare\n");
    expect(env).toMatch(SECRET_LINE);
    expect(env).toMatch(/^ADMIN_EMAIL=a@x\.pl$/m);
    expect(env).not.toContain("change-me");
  });
});

describe("create: gato-cli dependency", () => {
  type PackageJson = {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };

  async function packageJsonOf(dir: string): Promise<PackageJson> {
    return JSON.parse(await read(dir, "package.json")) as PackageJson;
  }

  it("a caret dependency lands in devDependencies of the project", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true, cliDependency: "^0.2.0" }));
    const packageJson = await packageJsonOf(dir);
    expect(packageJson.devDependencies?.["gato-cli"]).toBe("^0.2.0");
    expect(packageJson.dependencies?.["gato-cli"]).toBeUndefined();
  });

  it("a file: dependency lands in devDependencies unchanged", async () => {
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        yes: true,
        cliDependency: "file:/t/gato-cli-0.2.0.tgz",
      }),
    );
    expect((await packageJsonOf(dir)).devDependencies?.["gato-cli"]).toBe(
      "file:/t/gato-cli-0.2.0.tgz",
    );
  });

  it("gato-cli is the only devDependency of the fixture project and dependencies stay as assembled", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true, cliDependency: "^0.2.0" }));
    expect(await packageJsonOf(dir)).toMatchObject({
      dependencies: { zod: "^4.3.6" },
      devDependencies: { "gato-cli": "^0.2.0" },
    });
    expect((await packageJsonOf(dir)).devDependencies).toEqual({
      "gato-cli": "^0.2.0",
    });
  });

  it("without a dependency the project has no gato-cli key", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, yes: true, cliDependency: null }));
    const packageJson = await packageJsonOf(dir);
    expect(packageJson.devDependencies ?? {}).not.toHaveProperty("gato-cli");
    expect(packageJson.dependencies ?? {}).not.toHaveProperty("gato-cli");
  });

  it("an existing --cli-source file is accepted", async () => {
    const tarball = join(tmp, "gato-cli-0.2.0.tgz");
    await writeFile(tarball, "tgz");
    const dir = join(tmp, "acme-shop");
    await create(
      opts({
        target: dir,
        yes: true,
        cliSource: tarball,
        cliDependency: `file:${tarball}`,
      }),
    );
    expect((await packageJsonOf(dir)).devDependencies?.["gato-cli"]).toBe(
      `file:${tarball}`,
    );
  });

  it("a missing --cli-source fails before the project directory exists", async () => {
    const dir = join(tmp, "acme-shop");
    await expect(
      create(
        opts({
          target: dir,
          yes: true,
          cliSource: "/missing/gato-cli.tgz",
          cliDependency: "file:/missing/gato-cli.tgz",
        }),
      ),
    ).rejects.toThrow("--cli-source: /missing/gato-cli.tgz does not exist");
    expect(existsSync(dir)).toBe(false);
    expect(await readdir(tmp)).toEqual([]);
    expect(runner).not.toHaveBeenCalled();
  });

  it("a missing --cli-source fails before any question is asked", async () => {
    const scripted = scriptedPrompter([]);
    await expect(
      create(
        opts({
          prompter: scripted.prompter,
          yes: false,
          modules: null,
          cliSource: "/missing/gato-cli.tgz",
          cliDependency: "file:/missing/gato-cli.tgz",
        }),
      ),
    ).rejects.toThrow("--cli-source: /missing/gato-cli.tgz does not exist");
    expect(scripted.questions).toEqual([]);
    expect(existsSync(join(tmp, "acme-shop"))).toBe(false);
  });

  it("a missing --cli-source leaves an existing empty target empty", async () => {
    const dir = join(tmp, "acme-shop");
    await mkdir(dir);
    await expect(
      create(
        opts({
          target: dir,
          yes: true,
          cliSource: join(tmp, "nope.tgz"),
          cliDependency: null,
        }),
      ),
    ).rejects.toThrow(`--cli-source: ${join(tmp, "nope.tgz")} does not exist`);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe("create: a name apart from the folder", () => {
  it("writes acme-portal into the project in the folder frontend", async () => {
    const dir = join(tmp, "frontend");
    await create(opts({ target: dir, name: "acme-portal", yes: true }));
    expect(JSON.parse(await read(dir, "package.json")).name).toBe(
      "acme-portal",
    );
    expect(JSON.parse(await read(dir, "package-lock.json")).name).toBe(
      "acme-portal",
    );
    expect((await readState(dir)).project).toEqual({
      name: "Acme Portal",
      slug: "acme-portal",
    });
    expect(await read(dir, "docker-compose.yml")).toContain(
      "name: acme-portal",
    );
    expect(await read(dir, ".env")).toContain(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/acme_portal",
    );
  });

  it("offers the display name of the given name and keeps the slug with another title", async () => {
    const dir = join(tmp, "frontend");
    const { prompter, questions } = scriptedPrompter(["", "ACME"]);
    await create(opts({ target: dir, name: "acme-portal", prompter }));
    expect(
      questions.find(({ question }) => question === "Display name")?.fallback,
    ).toBe("Acme Portal");
    expect((await readState(dir)).project).toEqual({
      name: "ACME",
      slug: "acme-portal",
    });
  });

  it("allows a folder outside the name rule", async () => {
    const dir = join(tmp, "Front_End");
    await create(opts({ target: dir, name: "acme-portal", yes: true }));
    expect((await readState(dir)).project.slug).toBe("acme-portal");
  });

  it("the name null takes the folder", async () => {
    const dir = join(tmp, "acme-shop");
    await create(opts({ target: dir, name: null, yes: true }));
    expect((await readState(dir)).project.slug).toBe("acme-shop");
  });

  it("refuses Bad_Name and writes nothing", async () => {
    const dir = join(tmp, "frontend");
    expect(
      await messageOf(
        create(
          opts({
            target: dir,
            name: "Bad_Name",
            yes: true,
            git: true,
            install: true,
          }),
        ),
      ),
    ).toBe(
      'Project name "Bad_Name": use lowercase letters, digits and hyphens, start with a letter, 2–50 characters',
    );
    expect(existsSync(dir)).toBe(false);
    expect(commands()).toEqual([]);
  });
});
