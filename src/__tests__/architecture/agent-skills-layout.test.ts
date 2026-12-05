// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../../..");

const SKILLS = [
  "gato-task",
  "gato-extend",
  "gato-new-module",
  "gato-code-review",
  "gato-upgrade-dependency",
  "gato-spec",
  "gato-plan",
  "gato-ship",
  "gato-security-review",
];

const RENAMED_SKILLS = [
  "gato-new-module",
  "gato-code-review",
  "gato-upgrade-dependency",
  "gato-spec",
  "gato-plan",
  "gato-ship",
  "gato-security-review",
];

const INSTRUCTION_FILES = [
  "AGENTS.md",
  "CLAUDE.md",
  "CONTRIBUTING.md",
  ".github/README.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  "EXTENSION_POINTS.md",
  ...SKILLS.map((name) => `.agents/skills/${name}/SKILL.md`),
];

const FORBIDDEN_STRINGS = [
  "wa-code-review",
  "wa-new-module",
  "wa-upgrade-dependency",
  ...SKILLS.map((name) => `.claude/skills/${name}`),
];

const POLISH_DIACRITICS = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;

const readRepoFile = (relative: string): string => {
  const file = path.join(repoRoot, relative);
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
};

const linesOf = (relative: string): string[] =>
  readRepoFile(relative)
    .split(/\r?\n/)
    .map((line) => line.trim());

const frontmatterOf = (content: string): string =>
  content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";

const bodyOf = (content: string): string =>
  content.replace(/^---\r?\n[\s\S]*?\r?\n---/, "");

const descriptionOf = (content: string): string =>
  frontmatterOf(content)
    .match(/^description:[ \t]*(.*)$/m)?.[1]
    ?.trim() ?? "";

describe("skills live in .agents/skills", () => {
  describe.each(SKILLS)("%s", (name) => {
    const skillPath = `.agents/skills/${name}/SKILL.md`;

    it(`${skillPath} exists`, () => {
      expect(fs.existsSync(path.join(repoRoot, skillPath))).toBe(true);
    });

    it(`frontmatter has name: ${name}`, () => {
      expect(frontmatterOf(readRepoFile(skillPath))).toMatch(
        new RegExp(`^name:[ \\t]*${name}[ \\t]*$`, "m"),
      );
    });

    it("frontmatter has a non-empty description", () => {
      expect(descriptionOf(readRepoFile(skillPath))).not.toBe("");
    });
  });

  it("git tracks no file under .claude/skills", () => {
    expect(
      execFileSync("git", ["ls-files", ".claude/skills"], {
        cwd: repoRoot,
        encoding: "utf8",
      }),
    ).toBe("");
  });
});

describe("generated .claude/skills links", () => {
  it(".gitignore ignores /.claude/skills/", () => {
    expect(linesOf(".gitignore")).toContain("/.claude/skills/");
  });

  it(".dockerignore excludes .agents", () => {
    expect(linesOf(".dockerignore")).toContain(".agents");
  });

  it("postinstall links skills before prisma generate", () => {
    const pkg = JSON.parse(readRepoFile("package.json")) as {
      scripts?: Record<string, string>;
    };
    expect(
      pkg.scripts?.postinstall?.startsWith(
        "node .gato/bin/gato.mjs skills link && ",
      ),
    ).toBe(true);
  });

  it(".claude/settings.json has a SessionStart hook that runs gato skills link", () => {
    const settings = JSON.parse(readRepoFile(".claude/settings.json")) as {
      hooks?: { SessionStart?: unknown[] };
    };
    const entries = settings.hooks?.SessionStart ?? [];
    expect(
      entries.some((entry) => {
        const text = JSON.stringify(entry);
        return (
          text.includes(".gato/bin/gato.mjs") && text.includes("skills link")
        );
      }),
    ).toBe(true);
  });
});

describe.skipIf(!fs.existsSync(path.join(repoRoot, "gato/modules/core.json")))(
  "core module owns .agents/skills",
  () => {
    const coreFiles = (): string[] =>
      (
        JSON.parse(readRepoFile("gato/modules/core.json")) as {
          files?: string[];
        }
      ).files ?? [];

    it("files contains .agents/skills/**", () => {
      expect(coreFiles()).toContain(".agents/skills/**");
    });

    it("files does not contain .claude/skills/**", () => {
      expect(coreFiles()).not.toContain(".claude/skills/**");
    });
  },
);

describe("instructions use the new skill names and paths", () => {
  describe.each(INSTRUCTION_FILES)("%s", (file) => {
    it.each(FORBIDDEN_STRINGS)("does not mention %s", (forbidden) => {
      expect(readRepoFile(file)).not.toContain(forbidden);
    });
  });
});

describe("renamed skills are written in English", () => {
  it.each(RENAMED_SKILLS)(
    "%s body after the frontmatter has no Polish diacritics",
    (name) => {
      const content = readRepoFile(`.agents/skills/${name}/SKILL.md`);
      expect(content).not.toBe("");
      const body = bodyOf(content);
      const offending = body
        .split(/\r?\n/)
        .filter((line) => POLISH_DIACRITICS.test(line));
      expect(offending).toEqual([]);
    },
  );
});
