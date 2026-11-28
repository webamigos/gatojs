import {
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readlink,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { generate } from "../index.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "fixtures");
const tmpDirs: string[] = [];

async function copyFixture(name: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "gato-generate-skills-"));
  tmpDirs.push(dir);
  await cp(join(fixturesDir, name), dir, { recursive: true });
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tmpDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("generate: linki skilli", () => {
  it("linkuje skill z .agents/skills i nie wlicza linku do changed", async () => {
    const dir = await copyFixture("minimal");
    await mkdir(join(dir, ".agents/skills/a"), { recursive: true });
    await writeFile(join(dir, ".agents/skills/a/SKILL.md"), "# a\n");
    const result = await generate(dir);
    expect(result.skillLinks).toEqual({
      linked: [".claude/skills/a"],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(
      result.changed.filter((file) => file.startsWith(".claude/")),
    ).toEqual([]);
    expect(
      result.changed.filter((file) => file.startsWith(".agents/")),
    ).toEqual([]);
    expect((await lstat(join(dir, ".claude/skills/a"))).isSymbolicLink()).toBe(
      true,
    );
    expect(await readlink(join(dir, ".claude/skills/a"))).toBe(
      "../../.agents/skills/a",
    );
  });

  it("bez .agents/skills zwraca pusty raport linków", async () => {
    const dir = await copyFixture("minimal");
    const result = await generate(dir);
    expect(result.skillLinks).toEqual({
      linked: [],
      replaced: [],
      removed: [],
      skipped: [],
    });
  });

  it("drugie uruchomienie nie zgłasza ponownie istniejącego linku", async () => {
    const dir = await copyFixture("minimal");
    await mkdir(join(dir, ".agents/skills/a"), { recursive: true });
    await writeFile(join(dir, ".agents/skills/a/SKILL.md"), "# a\n");
    await generate(dir);
    const second = await generate(dir);
    expect(second.skillLinks).toEqual({
      linked: [],
      replaced: [],
      removed: [],
      skipped: [],
    });
    expect(second.changed).toEqual([]);
  });
});
