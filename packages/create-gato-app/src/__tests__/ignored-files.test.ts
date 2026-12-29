import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  EnclosingRepository,
  GitRunner,
} from "../enclosing-repository.js";
import { ignoredByRepository } from "../ignored-files.js";
import { createRepository, gitOutput, isolatedGit } from "./git-fixture.js";

const AUDIT = "src/shared/lib/audit.ts";
const PAGE = "src/app/page.tsx";

let base: string;
let root: string;

beforeEach(async () => {
  base = await realpath(
    await mkdtemp(join(tmpdir(), "create-gato-app-ignored-")),
  );
  root = join(base, "acme");
  await createRepository(root);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const realGit: GitRunner = async (args, cwd) => {
  const { code, stdout } = await isolatedGit(args, cwd);
  return { code, stdout };
};

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
}

function repositoryWith(prefix: string): EnclosingRepository {
  return { root, prefix, name: "acme" };
}

async function ignored(
  files: string[],
  prefix = "frontend",
  runGit: GitRunner = realGit,
) {
  for (const file of files) {
    await put(`${prefix}/${file}`, "");
  }
  return ignoredByRepository({
    repository: repositoryWith(prefix),
    files,
    runGit,
  });
}

describe("ignoredByRepository: rules that count", () => {
  it("a rule in the root counts, with the first path in sorted order as the example", async () => {
    await put(".gitignore", "lib/\n");
    await expect(
      ignored(["src/shared/lib/utils.ts", PAGE, AUDIT]),
    ).resolves.toEqual({
      count: 2,
      path: "frontend/src/shared/lib/audit.ts",
      rule: ".gitignore:1: lib/",
    });
  });

  it("the rule is the one of the example, with its line", async () => {
    await put(".gitignore", "# build\n*.tsx\nlib/\n");
    await expect(ignored([AUDIT, PAGE])).resolves.toEqual({
      count: 2,
      path: "frontend/src/app/page.tsx",
      rule: ".gitignore:2: *.tsx",
    });
  });

  it("a rule with a line number of two digits counts", async () => {
    await put(
      ".gitignore",
      "# 1\n# 2\n# 3\n# 4\n# 5\n# 6\n# 7\n# 8\n# 9\n# 10\n# 11\nlib/\n",
    );
    await expect(ignored([PAGE, AUDIT])).resolves.toEqual({
      count: 1,
      path: "frontend/src/shared/lib/audit.ts",
      rule: ".gitignore:12: lib/",
    });
  });

  it("a rule in .git/info/exclude counts", async () => {
    await put(".git/info/exclude", "lib/\n");
    await expect(ignored([PAGE, AUDIT])).resolves.toEqual({
      count: 1,
      path: "frontend/src/shared/lib/audit.ts",
      rule: ".git/info/exclude:1: lib/",
    });
  });

  it("a rule in the user's own excludes file counts", async () => {
    const excludes = join(base, "excludes");
    await writeFile(excludes, "lib/\n");
    await gitOutput(["config", "core.excludesFile", excludes], root);
    await expect(ignored([PAGE, AUDIT])).resolves.toEqual({
      count: 1,
      path: "frontend/src/shared/lib/audit.ts",
      rule: `${excludes}:1: lib/`,
    });
  });

  it("a rule in a folder between the root and the project counts", async () => {
    await put("apps/.gitignore", "lib/\n");
    await expect(ignored([PAGE, AUDIT], "apps/web")).resolves.toEqual({
      count: 1,
      path: "apps/web/src/shared/lib/audit.ts",
      rule: "apps/.gitignore:1: lib/",
    });
  });

  it("keeps spaces and non-ASCII letters in the path and in the rule", async () => {
    await put(".gitignore", "moje żółte pliki/\n");
    await expect(
      ignored(["docs/moje żółte pliki/zażółć gęślą.md", PAGE], "nowa apka"),
    ).resolves.toEqual({
      count: 1,
      path: "nowa apka/docs/moje żółte pliki/zażółć gęślą.md",
      rule: ".gitignore:1: moje żółte pliki/",
    });
  });
});

describe("ignoredByRepository: rules that do not count", () => {
  it("no rule gives null", async () => {
    await expect(ignored([PAGE, AUDIT])).resolves.toBeNull();
  });

  it("no files give null", async () => {
    await put(".gitignore", "lib/\n");
    await expect(ignored([])).resolves.toBeNull();
  });

  it.each(["frontend/.gitignore", "frontend/src/.gitignore"])(
    "a rule of the project itself in %s gives null",
    async (file) => {
      await put(file, "lib/\n");
      await expect(ignored([PAGE, AUDIT])).resolves.toBeNull();
    },
  );

  it("counts only the files hidden by the repository when the project has rules too", async () => {
    await put(".gitignore", "*.tsx\n");
    await put("frontend/.gitignore", "lib/\n");
    await expect(ignored([AUDIT, PAGE])).resolves.toEqual({
      count: 1,
      path: "frontend/src/app/page.tsx",
      rule: ".gitignore:1: *.tsx",
    });
  });

  it("a file that a ! pattern brings back does not count", async () => {
    await put(".gitignore", "*.ts\n!audit.ts\n");
    await expect(ignored([AUDIT])).resolves.toBeNull();
    await expect(ignored([AUDIT, "src/shared/lib/utils.ts"])).resolves.toEqual({
      count: 1,
      path: "frontend/src/shared/lib/utils.ts",
      rule: ".gitignore:1: *.ts",
    });
  });
});

describe("ignoredByRepository: many files and a failing git", () => {
  function numbered(count: number): string[] {
    return Array.from(
      { length: count },
      (_, index) => `notes/${String(index).padStart(4, "0")}.txt`,
    );
  }

  function countingGit(codeOfCall: (call: number) => number | null): {
    runGit: GitRunner;
    sizes: number[];
    folders: string[];
  } {
    const sizes: number[] = [];
    const folders: string[] = [];
    return {
      sizes,
      folders,
      runGit: async (args, cwd) => {
        sizes.push(args.filter((arg) => arg.endsWith(".txt")).length);
        folders.push(cwd);
        const result = await realGit(args, cwd);
        return { ...result, code: codeOfCall(sizes.length) ?? result.code };
      },
    };
  }

  function lookup(files: string[], runGit: GitRunner) {
    return ignoredByRepository({
      repository: repositoryWith("frontend"),
      files,
      runGit,
    });
  }

  it("asks for at most 1000 paths per call, in the root, and adds the answers up", async () => {
    await put(".gitignore", "*.txt\n");
    const { runGit, sizes, folders } = countingGit(() => null);
    await expect(lookup(numbered(2001).reverse(), runGit)).resolves.toEqual({
      count: 2001,
      path: "frontend/notes/0000.txt",
      rule: ".gitignore:1: *.txt",
    });
    expect(sizes).toEqual([1000, 1000, 1]);
    expect(folders).toEqual([root, root, root]);
  });

  it("1000 files take one call", async () => {
    await put(".gitignore", "*.txt\n");
    const { runGit, sizes } = countingGit(() => null);
    await expect(lookup(numbered(1000), runGit)).resolves.toMatchObject({
      count: 1000,
    });
    expect(sizes).toEqual([1000]);
  });

  it("a part without ignored files does not hide the others", async () => {
    await put(".gitignore", "1000.txt\n");
    const { runGit } = countingGit(() => null);
    await expect(lookup(numbered(1001), runGit)).resolves.toEqual({
      count: 1,
      path: "frontend/notes/1000.txt",
      rule: ".gitignore:1: 1000.txt",
    });
  });

  it.each([2, 127, 128])(
    "git exiting with %i gives null even with an answer",
    async (code) => {
      await put(".gitignore", "*.txt\n");
      const { runGit } = countingGit(() => code);
      await expect(lookup(numbered(3), runGit)).resolves.toBeNull();
    },
  );

  it("git failing in the second call gives null", async () => {
    await put(".gitignore", "*.txt\n");
    const { runGit } = countingGit((call) => (call === 2 ? 128 : null));
    await expect(lookup(numbered(1001), runGit)).resolves.toBeNull();
  });
});
