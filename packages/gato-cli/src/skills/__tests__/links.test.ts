import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { afterEach, describe, expect, it } from "vitest";
import {
  AGENT_SKILLS_DIR,
  CLAUDE_SKILLS_DIR,
  linkAgentSkills,
  skillLinkMessages,
} from "../links.js";

const EMPTY_REPORT = { linked: [], replaced: [], removed: [], skipped: [] };

const tmpDirs: string[] = [];

async function makeProject(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-skill-links-"));
  tmpDirs.push(dir);
  return dir;
}

async function writeSkill(
  projectDir: string,
  name: string,
  content = `# ${name}\n`,
): Promise<void> {
  await mkdir(join(projectDir, ".agents/skills", name), { recursive: true });
  await writeFile(
    join(projectDir, ".agents/skills", name, "SKILL.md"),
    content,
  );
}

async function claudeEntry(projectDir: string, name: string): Promise<string> {
  await mkdir(join(projectDir, ".claude/skills"), { recursive: true });
  return join(projectDir, ".claude/skills", name);
}

async function isSymlink(path: string): Promise<boolean> {
  return (await lstat(path)).isSymbolicLink();
}

async function isMissing(path: string): Promise<boolean> {
  return lstat(path).then(
    () => false,
    (error: NodeJS.ErrnoException) => error.code === "ENOENT",
  );
}

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("stałe katalogów", () => {
  it("wskazują .agents/skills i .claude/skills", () => {
    expect(AGENT_SKILLS_DIR).toBe(".agents/skills");
    expect(CLAUDE_SKILLS_DIR).toBe(".claude/skills");
  });
});

describe("linkAgentSkills", () => {
  it("bez katalogu .agents/skills zwraca pusty raport i nie tworzy .claude/skills", async () => {
    const projectDir = await makeProject();
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual(EMPTY_REPORT);
    expect(await isMissing(join(projectDir, ".claude/skills"))).toBe(true);
    expect(await isMissing(join(projectDir, ".claude"))).toBe(true);
  });

  it("na darwin linkuje każdy skill względnym symlinkiem ../../.agents/skills/<name>", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a", "skill a body");
    await writeSkill(projectDir, "b", "skill b body");
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [".claude/skills/a", ".claude/skills/b"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(await isSymlink(join(projectDir, ".claude/skills/a"))).toBe(true);
    expect(await readlink(join(projectDir, ".claude/skills/a"))).toBe(
      "../../.agents/skills/a",
    );
    expect(await readlink(join(projectDir, ".claude/skills/b"))).toBe(
      "../../.agents/skills/b",
    );
    expect(
      await readFile(join(projectDir, ".claude/skills/a/SKILL.md"), "utf8"),
    ).toBe("skill a body");
    expect(
      await readFile(join(projectDir, ".claude/skills/b/SKILL.md"), "utf8"),
    ).toBe("skill b body");
  });

  it("na linux tworzy ten sam względny symlink co na darwin", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a", "linux body");
    const report = await linkAgentSkills({ projectDir, platform: "linux" });
    expect(report).toEqual({
      linked: [".claude/skills/a"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(await readlink(join(projectDir, ".claude/skills/a"))).toBe(
      "../../.agents/skills/a",
    );
    expect(
      await readFile(join(projectDir, ".claude/skills/a/SKILL.md"), "utf8"),
    ).toBe("linux body");
  });

  it("na win32 tworzy link z absolutnym celem w katalogu projektu", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a", "win body");
    const report = await linkAgentSkills({ projectDir, platform: "win32" });
    expect(report).toEqual({
      linked: [".claude/skills/a"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(await readlink(join(projectDir, ".claude/skills/a"))).toBe(
      join(projectDir, ".agents/skills/a"),
    );
    expect(
      await readFile(join(projectDir, ".claude/skills/a/SKILL.md"), "utf8"),
    ).toBe("win body");
  });

  it("links gato-spec and gato-plan as directories holding SKILL.md and template.md without a warning", async () => {
    const projectDir = await makeProject();
    for (const name of ["gato-spec", "gato-plan"]) {
      await writeSkill(projectDir, name, `${name} skill`);
      await writeFile(
        join(projectDir, ".agents/skills", name, "template.md"),
        `${name} template`,
      );
    }
    const report = await linkAgentSkills({ projectDir, platform: "linux" });
    expect(report).toEqual({
      linked: [".claude/skills/gato-plan", ".claude/skills/gato-spec"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(
      await readFile(
        join(projectDir, ".claude/skills/gato-spec/template.md"),
        "utf8",
      ),
    ).toBe("gato-spec template");
    expect(
      await readFile(
        join(projectDir, ".claude/skills/gato-plan/SKILL.md"),
        "utf8",
      ),
    ).toBe("gato-plan skill");
  });

  it("links gato-security-review as one directory link without a warning", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "gato-security-review", "security skill");
    const report = await linkAgentSkills({ projectDir, platform: "linux" });
    expect(report).toEqual({
      linked: [".claude/skills/gato-security-review"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(
      await isSymlink(join(projectDir, ".claude/skills/gato-security-review")),
    ).toBe(true);
    expect(
      await readFile(
        join(projectDir, ".claude/skills/gato-security-review/SKILL.md"),
        "utf8",
      ),
    ).toBe("security skill");
  });

  it("raportuje ścieżki względne do projektu, posortowane po punktach kodowych", async () => {
    const projectDir = await makeProject();
    for (const name of ["b", "a-x", "Z", "a"]) {
      await writeSkill(projectDir, name);
    }
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report.linked).toEqual([
      ".claude/skills/Z",
      ".claude/skills/a",
      ".claude/skills/a-x",
      ".claude/skills/b",
    ]);
  });

  it("linkuje tylko katalogi z SKILL.md, pomija plik i katalog bez SKILL.md", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    await writeFile(join(projectDir, ".agents/skills/README.md"), "readme");
    await mkdir(join(projectDir, ".agents/skills/empty"));
    await mkdir(join(projectDir, ".agents/skills/notes"));
    await writeFile(join(projectDir, ".agents/skills/notes/NOTES.md"), "x");
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [".claude/skills/a"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(await readdir(join(projectDir, ".claude/skills"))).toEqual(["a"]);
  });

  it("drugie uruchomienie bez zmian zwraca pusty raport i nie odtwarza linków", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    await writeSkill(projectDir, "b");
    await linkAgentSkills({ projectDir, platform: "darwin" });
    const before = await lstat(join(projectDir, ".claude/skills/a"));
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual(EMPTY_REPORT);
    expect(await readlink(join(projectDir, ".claude/skills/a"))).toBe(
      "../../.agents/skills/a",
    );
    expect(await readlink(join(projectDir, ".claude/skills/b"))).toBe(
      "../../.agents/skills/b",
    );
    const after = await lstat(join(projectDir, ".claude/skills/a"));
    expect(after.ino).toBe(before.ino);
    expect(after.birthtimeMs).toBe(before.birthtimeMs);
  });

  it("drugie uruchomienie na win32 rozpoznaje istniejący link po celu i zwraca pusty raport", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    await linkAgentSkills({ projectDir, platform: "win32" });
    const before = await lstat(join(projectDir, ".claude/skills/a"));
    const report = await linkAgentSkills({ projectDir, platform: "win32" });
    expect(report).toEqual(EMPTY_REPORT);
    expect(await readlink(join(projectDir, ".claude/skills/a"))).toBe(
      join(projectDir, ".agents/skills/a"),
    );
    expect((await lstat(join(projectDir, ".claude/skills/a"))).ino).toBe(
      before.ino,
    );
  });

  it("na win32 uznaje za poprawny absolutny link zapisany inną, równoważną ścieżką", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    const link = await claudeEntry(projectDir, "a");
    await symlink(join(projectDir, ".agents/skills/./a"), link, "junction");
    const report = await linkAgentSkills({ projectDir, platform: "win32" });
    expect(report).toEqual(EMPTY_REPORT);
  });

  it("zastępuje symlink wskazujący gdzie indziej i nie rusza starego celu", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    await mkdir(join(projectDir, "somewhere/a"), { recursive: true });
    await writeFile(join(projectDir, "somewhere/a/SKILL.md"), "old target");
    const link = await claudeEntry(projectDir, "a");
    await symlink("../../somewhere/a", link);
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [],
      replaced: [".claude/skills/a"],
      removed: [],
      skipped: [],
    });
    expect(await readlink(link)).toBe("../../.agents/skills/a");
    expect(
      await readFile(join(projectDir, "somewhere/a/SKILL.md"), "utf8"),
    ).toBe("old target");
  });

  it("zastępuje symlink z błędnym względnym celem ../.agents/skills/a", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    const link = await claudeEntry(projectDir, "a");
    await symlink("../.agents/skills/a", link);
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report.replaced).toEqual([".claude/skills/a"]);
    expect(await readlink(link)).toBe("../../.agents/skills/a");
  });

  it("zastępuje pusty katalog symlinkiem", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a", "agents body");
    const entry = await claudeEntry(projectDir, "a");
    await mkdir(entry);
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [],
      replaced: [".claude/skills/a"],
      removed: [],
      skipped: [],
    });
    expect(await isSymlink(entry)).toBe(true);
    expect(await readlink(entry)).toBe("../../.agents/skills/a");
    expect(await readFile(join(entry, "SKILL.md"), "utf8")).toBe("agents body");
  });

  it("pomija niepusty katalog i zostawia jego zawartość", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a", "agents body");
    const entry = await claudeEntry(projectDir, "a");
    await mkdir(entry);
    await writeFile(join(entry, "SKILL.md"), "mine");
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [],
      replaced: [],
      removed: [],
      skipped: [".claude/skills/a"],
    });
    expect(await isSymlink(entry)).toBe(false);
    expect(await readFile(join(entry, "SKILL.md"), "utf8")).toBe("mine");
    expect(
      await readFile(join(projectDir, ".agents/skills/a/SKILL.md"), "utf8"),
    ).toBe("agents body");
  });

  it("pomija zwykły plik i zostawia jego treść", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    const entry = await claudeEntry(projectDir, "a");
    await writeFile(entry, "a plain file");
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [],
      replaced: [],
      removed: [],
      skipped: [".claude/skills/a"],
    });
    expect((await lstat(entry)).isFile()).toBe(true);
    expect(await readFile(entry, "utf8")).toBe("a plain file");
  });

  it("sortuje listy replaced i skipped po punktach kodowych", async () => {
    const projectDir = await makeProject();
    for (const name of ["b", "a", "D", "c"]) {
      await writeSkill(projectDir, name);
    }
    await mkdir(await claudeEntry(projectDir, "b"));
    await mkdir(await claudeEntry(projectDir, "a"));
    await writeFile(await claudeEntry(projectDir, "c"), "file");
    await writeFile(await claudeEntry(projectDir, "D"), "file");
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [],
      replaced: [".claude/skills/a", ".claude/skills/b"],
      removed: [],
      skipped: [".claude/skills/D", ".claude/skills/c"],
    });
  });

  it("usuwa link do .agents/skills, którego skill już nie istnieje", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    const link = await claudeEntry(projectDir, "old");
    await symlink("../../.agents/skills/old", link);
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [".claude/skills/a"],
      replaced: [],
      removed: [".claude/skills/old"],
      skipped: [],
    });
    expect(await isMissing(link)).toBe(true);
  });

  it("usuwa nieaktualny absolutny link po przemianowaniu skilla na win32", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "old");
    await writeSkill(projectDir, "keep");
    await linkAgentSkills({ projectDir, platform: "win32" });
    await rm(join(projectDir, ".agents/skills/old"), { recursive: true });
    const report = await linkAgentSkills({ projectDir, platform: "win32" });
    expect(report).toEqual({
      linked: [],
      replaced: [],
      removed: [".claude/skills/old"],
      skipped: [],
    });
    expect(await isMissing(join(projectDir, ".claude/skills/old"))).toBe(true);
    expect(await readlink(join(projectDir, ".claude/skills/keep"))).toBe(
      join(projectDir, ".agents/skills/keep"),
    );
  });

  it("sortuje listę removed po punktach kodowych", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    for (const name of ["y", "x"]) {
      await symlink(
        `../../.agents/skills/${name}`,
        await claudeEntry(projectDir, name),
      );
    }
    await symlink("../../.agents/skills/B", await claudeEntry(projectDir, "B"));
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report.removed).toEqual([
      ".claude/skills/B",
      ".claude/skills/x",
      ".claude/skills/y",
    ]);
  });

  it.each([
    ["istniejący", true],
    ["nieistniejący", false],
  ])(
    "nie rusza symlinku wskazującego poza .agents/skills (cel %s)",
    async (_label, targetExists) => {
      const projectDir = await makeProject();
      await writeSkill(projectDir, "a");
      if (targetExists) {
        await mkdir(join(projectDir, "elsewhere/mine"), { recursive: true });
      }
      const link = await claudeEntry(projectDir, "mine");
      await symlink("../../elsewhere/mine", link);
      const report = await linkAgentSkills({ projectDir, platform: "darwin" });
      expect(report).toEqual({
        linked: [".claude/skills/a"],
        replaced: [],
        removed: [],
        skipped: [],
      });
      expect(await readlink(link)).toBe("../../elsewhere/mine");
    },
  );

  it("nie rusza symlinku do katalogu o nazwie zaczynającej się od .agents/skills", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    const link = await claudeEntry(projectDir, "mine");
    await symlink("../../.agents/skills-extra/mine", link);
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [".claude/skills/a"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(await readlink(link)).toBe("../../.agents/skills-extra/mine");
  });

  it("nie rusza własnego katalogu bez odpowiednika w .agents/skills", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    const own = await claudeEntry(projectDir, "own");
    await mkdir(own);
    await writeFile(join(own, "SKILL.md"), "own skill");
    await mkdir(join(own, "refs"));
    await writeFile(join(own, "refs/notes.md"), "notes");
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [".claude/skills/a"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(await isSymlink(own)).toBe(false);
    expect(await readFile(join(own, "SKILL.md"), "utf8")).toBe("own skill");
    expect(await readFile(join(own, "refs/notes.md"), "utf8")).toBe("notes");
  });

  it("nie rusza pustego własnego katalogu bez odpowiednika w .agents/skills", async () => {
    const projectDir = await makeProject();
    await writeSkill(projectDir, "a");
    const own = await claudeEntry(projectDir, "own");
    await mkdir(own);
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report.removed).toEqual([]);
    expect((await lstat(own)).isDirectory()).toBe(true);
  });

  it("przekazuje dalej błąd systemu plików inny niż ENOENT", async () => {
    const projectDir = await makeProject();
    await mkdir(join(projectDir, ".agents"));
    await writeFile(join(projectDir, ".agents/skills"), "not a directory");
    await expect(
      linkAgentSkills({ projectDir, platform: "darwin" }),
    ).rejects.toMatchObject({ code: "ENOTDIR" });
  });

  it("przy pustym .agents/skills i bez .claude zwraca pusty raport i nie tworzy .claude", async () => {
    const projectDir = await makeProject();
    await mkdir(join(projectDir, ".agents/skills"), { recursive: true });
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual(EMPTY_REPORT);
    expect(await isMissing(join(projectDir, ".claude"))).toBe(true);
  });

  it("przy pustym .agents/skills usuwa link do nieistniejącego skilla", async () => {
    const projectDir = await makeProject();
    await mkdir(join(projectDir, ".agents/skills"), { recursive: true });
    const link = await claudeEntry(projectDir, "old");
    await symlink("../../.agents/skills/old", link);
    const report = await linkAgentSkills({ projectDir, platform: "darwin" });
    expect(report).toEqual({
      linked: [],
      replaced: [],
      removed: [".claude/skills/old"],
      skipped: [],
    });
    expect(await isMissing(link)).toBe(true);
  });
});

describe("skillLinkMessages", () => {
  it("opisuje każdą listę raportu własnym komunikatem", () => {
    expect(
      skillLinkMessages({
        linked: [".claude/skills/a"],
        replaced: [".claude/skills/b"],
        removed: [".claude/skills/c"],
        skipped: [".claude/skills/d"],
      }),
    ).toEqual({
      info: [
        "linked .claude/skills/a",
        "relinked .claude/skills/b",
        "removed stale link .claude/skills/c",
      ],
      warnings: [
        ".claude/skills/d is not a link to .agents/skills/d; left as is (move it to .agents/skills/d to share it with every agent)",
      ],
    });
  });

  it("dla pustego raportu nie zwraca komunikatów", () => {
    expect(skillLinkMessages(EMPTY_REPORT)).toEqual({ info: [], warnings: [] });
  });

  it("ostrzeżenie wskazuje skill o tej samej nazwie w .agents/skills", () => {
    expect(
      skillLinkMessages({
        linked: [],
        replaced: [],
        removed: [],
        skipped: [".claude/skills/gato-task", ".claude/skills/mine"],
      }).warnings,
    ).toEqual([
      ".claude/skills/gato-task is not a link to .agents/skills/gato-task; left as is (move it to .agents/skills/gato-task to share it with every agent)",
      ".claude/skills/mine is not a link to .agents/skills/mine; left as is (move it to .agents/skills/mine to share it with every agent)",
    ]);
  });

  it("zachowuje kolejność: linked, potem relinked, potem removed", () => {
    expect(
      skillLinkMessages({
        linked: [".claude/skills/z", ".claude/skills/y"],
        replaced: [".claude/skills/a"],
        removed: [".claude/skills/m"],
        skipped: [],
      }).info,
    ).toEqual([
      "linked .claude/skills/z",
      "linked .claude/skills/y",
      "relinked .claude/skills/a",
      "removed stale link .claude/skills/m",
    ]);
  });

  const skillPath = fc
    .stringMatching(/^[a-z][a-z0-9-]{0,15}$/)
    .map((name) => `.claude/skills/${name}`);

  test.prop([
    fc.array(skillPath, { maxLength: 4 }),
    fc.array(skillPath, { maxLength: 4 }),
    fc.array(skillPath, { maxLength: 4 }),
    fc.array(skillPath, { maxLength: 4 }),
  ])(
    "liczba komunikatów odpowiada liczbie wpisów raportu",
    (linked, replaced, removed, skipped) => {
      const messages = skillLinkMessages({
        linked,
        replaced,
        removed,
        skipped,
      });
      expect(messages.info).toHaveLength(
        linked.length + replaced.length + removed.length,
      );
      expect(messages.warnings).toHaveLength(skipped.length);
      messages.warnings.forEach((warning, index) => {
        expect(warning.startsWith(`${skipped[index]} is not a link to `)).toBe(
          true,
        );
      });
    },
  );
});
