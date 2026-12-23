// @vitest-environment node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkCitedPaths,
  extractCitedPaths,
  findMissingCitedPaths,
} from "../../../scripts/lib/architecture/cited-paths";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const nothingExists = () => false;

describe("extractCitedPaths", () => {
  it("bierze ścieżki z backticków i z celów linków w kolejności wystąpienia", () => {
    expect(
      extractCitedPaths(
        "plik `src/a.ts`, link [b](prisma/schema/auth.prisma) i `scripts/c.ts`",
      ),
    ).toEqual(["src/a.ts", "prisma/schema/auth.prisma", "scripts/c.ts"]);
  });

  it("nie zwraca duplikatów", () => {
    expect(extractCitedPaths("`src/a.ts` i znowu `src/a.ts`")).toEqual([
      "src/a.ts",
    ]);
  });

  it.each([
    "e2e/auth.spec.ts",
    ".claude/hooks/block-comments.mjs",
    ".github/workflows/ci.yml",
    "CLAUDE.md",
    ".agents/skills/gato-task/SKILL.md",
    "mutation-gate.json",
    ".env.example",
    "docker-compose.yml",
    "vitest.integration.config.ts",
    "tsconfig.jsonc",
    "lefthook.yaml",
    "netlify.toml",
    "eslint.config.mjs",
    "postcss.config.cjs",
    "next.config.js",
    "vite.config.mts",
    "gato/gato.json",
  ])("rozpoznaje %s jako ścieżkę repo", (candidate) => {
    expect(extractCitedPaths(`zob. \`${candidate}\``)).toEqual([candidate]);
  });

  it.each([
    "test.prop",
    "auth.api",
    "Object.assign",
    "env.ts",
    "page.tsx",
    "thresholds.break",
    "https://example.com/docs/a.md",
    "npm run verify",
    "src/a.ts i src/b.ts",
    "organizationId",
    "README.mdx",
    "apps/web/next.config.ts",
    "next.config.js.map",
  ])("nie traktuje %s jako ścieżki", (candidate) => {
    expect(extractCitedPaths(`zob. \`${candidate}\``)).toEqual([]);
  });

  it("nie traktuje URL-a w linku jako ścieżki", () => {
    expect(extractCitedPaths("[kit](https://github.com/x/y)")).toEqual([]);
  });
});

describe("findMissingCitedPaths", () => {
  it("zgłasza brakującą ścieżkę, pomija wzorzec z <x> i odsyłacz do docs/ z kotwicą", () => {
    expect(
      findMissingCitedPaths(
        "zob. `src/nope.ts` i `src/features/<x>/module.ts` oraz [d](docs/02-architektura.md#a)",
        nothingExists,
      ),
    ).toEqual(["src/nope.ts"]);
  });

  it("odcina kotwicę przed sprawdzeniem istnienia", () => {
    const exists = (candidate: string) => candidate === "src/a.ts";
    expect(
      findMissingCitedPaths("[a](src/a.ts#L1) i `src/a.ts#sekcja`", exists),
    ).toEqual([]);
  });

  it("zgłasza brakującą ścieżkę bez kotwicy", () => {
    expect(
      findMissingCitedPaths("[a](src/nope.ts#L10)", nothingExists),
    ).toEqual(["src/nope.ts"]);
  });

  it("pomija docs/ i kit/, bo to katalogi tylko kitu", () => {
    expect(
      findMissingCitedPaths(
        "`docs/08-testy.md`, [k](kit/modules/core.json) i `packages/gato-cli/src/`",
        nothingExists,
      ),
    ).toEqual([]);
  });

  it("skips gato/ and kit/ paths, which exist only in the GatoJS repository", () => {
    expect(
      findMissingCitedPaths(
        "`gato/gato.json`, [m](gato/modules/core.json) and `kit/kit.json`",
        nothingExists,
      ),
    ).toEqual([]);
  });

  it("still reports a missing path under scripts/ next to a gato/ path", () => {
    expect(
      findMissingCitedPaths(
        "`gato/gato.json` and `scripts/nope.ts`",
        nothingExists,
      ),
    ).toEqual(["scripts/nope.ts"]);
  });

  it("pomija kandydatów z <, * i {", () => {
    expect(
      findMissingCitedPaths(
        "`src/features/<x>/module.ts`, `src/**/*.test.ts`, `src/a.{ts,tsx}`, `scripts/*`",
        nothingExists,
      ),
    ).toEqual([]);
  });

  it("sprawdza ścieżkę katalogu z końcowym ukośnikiem", () => {
    expect(findMissingCitedPaths("`src/nope/`", nothingExists)).toEqual([
      "src/nope/",
    ]);
  });

  it("sprawdza pliki z katalogu głównego", () => {
    expect(
      findMissingCitedPaths(
        "`CLAUDE.md`, `.env.example` i `vitest.integration.config.ts`",
        nothingExists,
      ),
    ).toEqual(["CLAUDE.md", ".env.example", "vitest.integration.config.ts"]);
  });

  it("skips mutation-gate.json, which exists only in the GatoJS repository", () => {
    expect(
      findMissingCitedPaths(
        "`mutation-gate.json` and [g](mutation-gate.json) next to `nope.md`",
        nothingExists,
      ),
    ).toEqual(["nope.md"]);
  });

  it("pomija kandydatów z <, * i {", () => {
    expect(
      findMissingCitedPaths(
        "`src/features/<x>/module.ts`, `src/**/*.test.ts`, `src/a.{ts,tsx}`, `scripts/*`",
        nothingExists,
      ),
    ).toEqual([]);
  });

  it("sprawdza ścieżkę katalogu z końcowym ukośnikiem", () => {
    expect(findMissingCitedPaths("`src/nope/`", nothingExists)).toEqual([
      "src/nope/",
    ]);
  });

  it("sprawdza pliki z katalogu głównego", () => {
    expect(
      findMissingCitedPaths(
        "`CLAUDE.md`, `.env.example` i `vitest.integration.config.ts`",
        nothingExists,
      ),
    ).toEqual(["CLAUDE.md", ".env.example", "vitest.integration.config.ts"]);
  });

  it("skips mutation-gate.json, which exists only in the GatoJS repository", () => {
    expect(
      findMissingCitedPaths(
        "`mutation-gate.json` and [g](mutation-gate.json) next to `nope.md`",
        nothingExists,
      ),
    ).toEqual(["nope.md"]);
  });

  it("still checks a path that only starts with mutation-gate.json", () => {
    expect(
      findMissingCitedPaths("`mutation-gate.json.bak`", nothingExists),
    ).toEqual([]);
  });

  it.each([
    "`prisma/migrations`",
    "`prisma/migrations/`",
    "`prisma/migrations#a`",
  ])(
    "does not report %s, which a new project lacks before its first migration",
    (markdown) => {
      expect(findMissingCitedPaths(markdown, nothingExists)).toEqual([]);
    },
  );

  it("still reports a missing file inside prisma/migrations", () => {
    expect(
      findMissingCitedPaths(
        "`prisma/migrations/20260101000000_init/migration.sql`",
        nothingExists,
      ),
    ).toEqual(["prisma/migrations/20260101000000_init/migration.sql"]);
  });

  it("still reports another missing directory under prisma/", () => {
    expect(findMissingCitedPaths("`prisma/schema/`", nothingExists)).toEqual([
      "prisma/schema/",
    ]);
  });

  it("istniejące ścieżki nie są naruszeniem", () => {
    const existing = new Set(["src/a.ts", "AGENTS.md"]);
    expect(
      findMissingCitedPaths("`src/a.ts`, [x](AGENTS.md), `src/b.ts`", (p) =>
        existing.has(p),
      ),
    ).toEqual(["src/b.ts"]);
  });

  it("zwraca braki bez duplikatów w kolejności wystąpienia", () => {
    expect(
      findMissingCitedPaths(
        "`src/b.ts` `src/a.ts` [b](src/b.ts) `src/a.ts`",
        nothingExists,
      ),
    ).toEqual(["src/b.ts", "src/a.ts"]);
  });

  it("nie zgłasza słów z kropką, które nie są ścieżkami", () => {
    expect(
      findMissingCitedPaths(
        "`test.prop`, `auth.api`, `Object.assign`, `env.ts`, `page.tsx`, `thresholds.break`, [u](https://x.dev/src/a.ts)",
        nothingExists,
      ),
    ).toEqual([]);
  });
});

describe("checkCitedPaths", () => {
  let root: string;

  const write = (relative: string, content: string) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "arch-"));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("istniejące pliki i katalogi przechodzą", () => {
    write("src/real.ts", "");
    fs.mkdirSync(path.join(root, "src/dir"), { recursive: true });
    write("AGENTS.md", "`src/real.ts`, `src/dir/` i `CLAUDE.md`");
    write("CLAUDE.md", "[a](AGENTS.md)");
    expect(checkCitedPaths(root)).toEqual([]);
  });

  it("zgłasza brakującą ścieżkę w AGENTS.md", () => {
    write("src/real.ts", "");
    write("AGENTS.md", "`src/real.ts` i `src/nope.ts`");
    expect(checkCitedPaths(root)).toEqual(["AGENTS.md: src/nope.ts"]);
  });

  it("zgłasza brakującą ścieżkę w CLAUDE.md", () => {
    write("CLAUDE.md", "`scripts/nope.ts`");
    expect(checkCitedPaths(root)).toEqual(["CLAUDE.md: scripts/nope.ts"]);
  });

  it("czyta pliki .md w .claude rekurencyjnie", () => {
    write(".claude/agents/x.md", "`src/nope.ts`");
    write(".claude/skills/a/b/SKILL.md", "[p](prisma/nope.prisma)");
    expect([...checkCitedPaths(root)].sort()).toEqual([
      ".claude/agents/x.md: src/nope.ts",
      ".claude/skills/a/b/SKILL.md: prisma/nope.prisma",
    ]);
  });

  it("reads SKILL.md files in .agents/skills like .claude markdown", () => {
    write(".agents/skills/a/SKILL.md", "`src/nope.ts`");
    expect(checkCitedPaths(root)).toEqual([
      ".agents/skills/a/SKILL.md: src/nope.ts",
    ]);
  });

  it("reports a missing .agents/skills path cited in AGENTS.md", () => {
    write(".agents/skills/real/SKILL.md", "");
    write(
      "AGENTS.md",
      "`.agents/skills/real/SKILL.md` and `.agents/skills/x/SKILL.md`",
    );
    expect(checkCitedPaths(root)).toEqual([
      "AGENTS.md: .agents/skills/x/SKILL.md",
    ]);
  });

  it("does not scan a skill twice through its .claude/skills link", () => {
    write(".agents/skills/a/SKILL.md", "`src/nope.ts`");
    fs.mkdirSync(path.join(root, ".claude/skills"), { recursive: true });
    fs.symlinkSync(
      "../../.agents/skills/a",
      path.join(root, ".claude/skills/a"),
    );
    expect(checkCitedPaths(root)).toEqual([
      ".agents/skills/a/SKILL.md: src/nope.ts",
    ]);
  });

  it("does not report the optional companion files cited in AGENTS.md when they are absent", () => {
    write(
      "AGENTS.md",
      "read `AGENTS.project.md` first; extend `mutation-gate.project.json`",
    );
    expect(checkCitedPaths(root)).toEqual([]);
  });

  it("does not report the optional companion files cited in CLAUDE.md, also as link targets", () => {
    write(
      "CLAUDE.md",
      "[p](AGENTS.project.md), `AGENTS.project.md` and [g](mutation-gate.project.json)",
    );
    expect(checkCitedPaths(root)).toEqual([]);
  });

  it("still reports another absent root file cited next to the companion files", () => {
    write(
      "AGENTS.md",
      "`AGENTS.project.md`, `mutation-gate.project.json` and `nope.md`",
    );
    expect(checkCitedPaths(root)).toEqual(["AGENTS.md: nope.md"]);
  });

  it("does not report mutation-gate.json cited in AGENTS.md when it is absent", () => {
    write("AGENTS.md", "`mutation-gate.project.json` and `mutation-gate.json`");
    expect(checkCitedPaths(root)).toEqual([]);
  });

  it("does not report tenant-guard.project.json cited in AGENTS.md when it is absent", () => {
    write("AGENTS.md", "`tenant-guard.project.json` and `nope.json`");
    expect(checkCitedPaths(root)).toEqual(["AGENTS.md: nope.json"]);
  });

  it("does not report api-routes.project.json cited in AGENTS.md when it is absent", () => {
    write("AGENTS.md", "`api-routes.project.json` and `nope.json`");
    expect(checkCitedPaths(root)).toEqual(["AGENTS.md: nope.json"]);
  });

  it("does not report prisma/migrations cited in AGENTS.md of a project without migrations", () => {
    write("AGENTS.md", "`prisma/migrations`");
    expect(checkCitedPaths(root)).toEqual([]);
  });

  it("nie czyta README.md", () => {
    write("README.md", "`src/nope.ts`");
    expect(checkCitedPaths(root)).toEqual([]);
  });
});

describe("instrukcje agentów w repo", () => {
  it("cytują tylko istniejące ścieżki", () => {
    expect(checkCitedPaths(repoRoot)).toEqual([]);
  });
});

describe.runIf(fs.existsSync(path.join(repoRoot, "gato/gato.json")))(
  "mutation-gate.json ownership in the repository",
  () => {
    const readJson = (relative: string) =>
      JSON.parse(fs.readFileSync(path.join(repoRoot, relative), "utf8")) as {
        files?: string[];
        gatoOnly?: string[];
      };

    it("is not a core file, so it does not ship into projects", () => {
      expect(readJson("gato/modules/core.json").files).not.toContain(
        "mutation-gate.json",
      );
    });

    it("is listed in gatoOnly", () => {
      expect(readJson("gato/gato.json").gatoOnly).toContain(
        "mutation-gate.json",
      );
    });
  },
);
