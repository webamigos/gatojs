import { execFile } from "node:child_process";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prompter } from "../../process/prompter.js";
import {
  makeKitRepo,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import { create } from "../create.js";
import type { CreateOptions } from "../create.js";

// WHY: tests spawn git; on a loaded runner that passes the default 5 s.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const removals = vi.hoisted(() => ({ failsAt: 0, inProject: 0 }));

// WHY: macOS lists a directory in name order, so the project listing is reversed to prove that create
// sorts the files it names itself.
vi.mock("node:fs/promises", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...original,
    readdir: (async (...args: Parameters<typeof original.readdir>) => {
      const entries = await original.readdir(...args);
      return String(args[0]).endsWith("acme-shop")
        ? [...entries].reverse()
        : entries;
    }) as typeof original.readdir,
    rm: (async (...args: Parameters<typeof original.rm>) => {
      if (dirname(String(args[0])).endsWith("acme-shop")) {
        removals.inProject += 1;
        if (removals.inProject === removals.failsAt) {
          throw new Error("EACCES: permission denied");
        }
      }
      return original.rm(...args);
    }) as typeof original.rm,
  };
});

vi.mock("node:fs", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:fs")>();
  return {
    ...original,
    readdirSync: ((...args: Parameters<typeof original.readdirSync>) => {
      const entries = original.readdirSync(...args);
      return String(args[0]).endsWith("acme-shop")
        ? [...entries].reverse()
        : entries;
    }) as typeof original.readdirSync,
  };
});

const execute = promisify(execFile);
const ORIGIN = "https://example.com/acme/acme-shop.git";
const COMMIT_SUBJECT = "chore: initial commit from GatoJS v0.1.0";
const GITHUB_FILES = {
  "README.md": "# the user's readme\n",
  LICENSE: "the user's license\n",
  ".gitignore": "private/\n",
};

let kit: string;
let tmp: string;
let dir: string;
let logs: string[];
let commands: string[];

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await execute("git", args, { cwd })).stdout.trim();
}

async function initialise(
  target: string,
  files: Record<string, string>,
): Promise<void> {
  await mkdir(target, { recursive: true });
  await git(target, "init", "-q", "-b", "trunk");
  await git(target, "config", "user.name", "Test");
  await git(target, "config", "user.email", "test@example.com");
  await git(target, "remote", "add", "origin", ORIGIN);
  if (Object.keys(files).length === 0) {
    return;
  }
  for (const [path, content] of Object.entries(files)) {
    await writeFile(join(target, path), content);
  }
  await git(target, "add", "-A");
  await git(target, "commit", "-q", "-m", "Initial commit");
}

async function subjects(target: string): Promise<string[]> {
  return (await git(target, "log", "--format=%s")).split("\n");
}

async function names(target: string): Promise<string[]> {
  return (await readdir(target)).sort();
}

function text(path: string): Promise<string> {
  return readFile(join(dir, path), "utf8");
}

async function expectSameRemoteAndBranch(): Promise<void> {
  expect(await git(dir, "remote", "get-url", "origin")).toBe(ORIGIN);
  expect(await git(dir, "symbolic-ref", "--short", "HEAD")).toBe("trunk");
}

function unreadableGit(): string {
  return `Git cannot read ${join(dir, ".git")} (git status there says why); repair it or choose another name.`;
}

function options(overrides: Partial<CreateOptions> = {}): CreateOptions {
  return {
    target: dir,
    kitDir: kit,
    modules: [],
    locales: null,
    defaultLocale: null,
    title: null,
    adminEmail: null,
    yes: true,
    setup: false,
    install: true,
    git: true,
    cliSource: null,
    cliDependency: null,
    runner: async (command, args, cwd) => {
      commands.push([command, ...args].join(" "));
      if (command === "git") {
        await git(cwd, ...args);
      }
    },
    prompter: {
      ask: async (_question, fallback) => fallback,
      confirm: async (_question, fallback) => fallback,
      select: async () => ["en"],
    },
    log: (line) => logs.push(line),
    ...overrides,
  };
}

async function shipRootFiles(): Promise<void> {
  await writeFile(join(kit, "README.md"), "# Gato Project\n");
  await writeFile(join(kit, ".gitignore"), ".env\nnode_modules/\n");
  await writeFile(join(kit, "LICENSE"), "the license of GatoJS\n");
  const manifestPath = join(kit, "gato/modules/core.json");
  await writeFile(
    manifestPath,
    (await readFile(manifestPath, "utf8")).replace(
      '"docs/**"',
      '"docs/**", "README.md", ".gitignore"',
    ),
  );
  await git(kit, "add", "-A");
}

async function breakAssembly(): Promise<void> {
  await writeFile(
    join(kit, ".env.example"),
    "DATABASE_URL=x\n# gato:modules:start\n",
  );
}

beforeEach(async () => {
  vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  vi.stubEnv("GIT_CONFIG_SYSTEM", "/dev/null");
  vi.stubEnv("GIT_DIR", undefined);
  vi.stubEnv("GIT_WORK_TREE", undefined);
  vi.stubEnv("GIT_INDEX_FILE", undefined);
  kit = await makeKitRepo("source");
  await shipRootFiles();
  tmp = await makeTempDir();
  dir = join(tmp, "acme-shop");
  logs = [];
  commands = [];
  removals.failsAt = 0;
  removals.inProject = 0;
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDirs();
});

describe("create: in a freshly cloned repository", () => {
  it("without commits makes one commit and keeps the remote and the branch", async () => {
    await initialise(dir, {});
    await create(options());
    expect(await subjects(dir)).toEqual([COMMIT_SUBJECT]);
    await expectSameRemoteAndBranch();
    expect(commands).toEqual([
      "npm install",
      "git add -A",
      `git commit -q --no-verify -m ${COMMIT_SUBJECT}`,
    ]);
    expect(logs.join("\n")).not.toContain("README.md");
    expect(logs.join("\n")).not.toContain("Replaced with");
  });

  it("with the three files of GitHub replaces README.md and .gitignore, says so and keeps LICENSE", async () => {
    await initialise(dir, GITHUB_FILES);
    await create(options());
    expect(await subjects(dir)).toEqual([COMMIT_SUBJECT, "Initial commit"]);
    await expectSameRemoteAndBranch();
    expect(await text("README.md")).toBe("# Acme Shop\n");
    expect(await text(".gitignore")).toBe(".env\nnode_modules/\n");
    expect(await text("LICENSE")).toBe("the user's license\n");
    expect(await git(dir, "show", "HEAD~1:README.md")).toBe(
      "# the user's readme",
    );
    expect(logs.join("\n")).toContain("README.md, .gitignore");
    expect(logs.join("\n")).not.toContain("LICENSE");
    expect(commands).not.toContain("git init -q");
  });

  it("without git runs no git command and makes no commit", async () => {
    await initialise(dir, GITHUB_FILES);
    await create(options({ git: false }));
    expect(commands).toEqual(["npm install"]);
    expect(await subjects(dir)).toEqual(["Initial commit"]);
    expect(await text("README.md")).toBe("# Acme Shop\n");
    await expectSameRemoteAndBranch();
  });

  it("a linked worktree is accepted and keeps its .git file", async () => {
    const main = join(tmp, "main-checkout");
    await initialise(main, GITHUB_FILES);
    await git(main, "worktree", "add", "-q", "-b", "feature", dir);
    const gitFile = await text(".git");
    await create(options());
    expect(await text(".git")).toBe(gitFile);
    expect(await subjects(dir)).toEqual([COMMIT_SUBJECT, "Initial commit"]);
    expect(await subjects(main)).toEqual(["Initial commit"]);
  });

  it("a README.md that is a link never changes the file it points to", async () => {
    const outside = join(tmp, "notes.md");
    await writeFile(outside, "my notes\n");
    await initialise(dir, {});
    await symlink("../notes.md", join(dir, "README.md"));
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "Initial commit");
    await create(options()).catch(() => undefined);
    expect(await readFile(outside, "utf8")).toBe("my notes\n");
  });
});

type Refusal = [
  name: string,
  committed: Record<string, string>,
  change: () => Promise<unknown>,
  names: string,
];

const REFUSALS: Refusal[] = [
  [
    "a README.md with a change",
    GITHUB_FILES,
    () => writeFile(join(dir, "README.md"), "my draft\n"),
    "README.md",
  ],
  [
    "a .gitignore with a staged change",
    GITHUB_FILES,
    async () => {
      await writeFile(join(dir, ".gitignore"), "my draft\n");
      await git(dir, "add", ".gitignore");
    },
    ".gitignore",
  ],
  [
    "a README.md with a change and a new LICENSE",
    { "README.md": "# the user's readme\n" },
    async () => {
      await writeFile(join(dir, "README.md"), "my draft\n");
      await writeFile(join(dir, "LICENSE"), "my license\n");
    },
    "LICENSE, README.md",
  ],
  [
    "a README.md that was never committed",
    {},
    () => writeFile(join(dir, "README.md"), "my draft\n"),
    "README.md",
  ],
  [
    "a README.md that git ignores",
    { ".gitignore": "README.md\n" },
    () => writeFile(join(dir, "README.md"), "my draft\n"),
    "README.md",
  ],
  [
    "a new README.md in a repository that hides untracked files",
    { LICENSE: "the user's license\n" },
    async () => {
      await writeFile(join(dir, "README.md"), "my draft\n");
      await git(dir, "config", "status.showUntrackedFiles", "no");
    },
    "README.md",
  ],
  [
    "a committed index.html",
    { ...GITHUB_FILES, "index.html": "my draft\n" },
    async () => undefined,
    "index.html",
  ],
  [
    "an ignored folder of the user",
    GITHUB_FILES,
    async () => {
      await mkdir(join(dir, "private"));
      await writeFile(join(dir, "private/notes.txt"), "my draft\n");
    },
    "private",
  ],
  [
    "a clone whose three files are deleted",
    GITHUB_FILES,
    async () => {
      await rm(join(dir, "README.md"));
      await rm(join(dir, "LICENSE"));
      await rm(join(dir, ".gitignore"));
    },
    ".gitignore, LICENSE, README.md",
  ],
  [
    "a clone whose README.md is deleted",
    GITHUB_FILES,
    () => rm(join(dir, "README.md")),
    "README.md",
  ],
  [
    "a clone made with --no-checkout",
    GITHUB_FILES,
    async () => {
      const upstream = `${dir}-upstream`;
      await rename(dir, upstream);
      await git(dirname(dir), "clone", "-q", "--no-checkout", upstream, dir);
      await git(dir, "remote", "set-url", "origin", ORIGIN);
    },
    ".gitignore, LICENSE, README.md",
  ],
  [
    "three other files",
    { "c.txt": "c", "a.txt": "a", "b.txt": "b" },
    async () => undefined,
    "a.txt, b.txt, c.txt",
  ],
  [
    "four other files",
    { "d.txt": "d", "c.txt": "c", "a.txt": "a", "b.txt": "b" },
    async () => undefined,
    "a.txt, b.txt, c.txt and 1 more",
  ],
  [
    "five other files",
    { "e.txt": "e", "d.txt": "d", "c.txt": "c", "a.txt": "a", "b.txt": "b" },
    async () => undefined,
    "a.txt, b.txt, c.txt and 2 more",
  ],
];

async function filesOutsideGit(): Promise<Record<string, string>> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !path.startsWith(join(dir, ".git", "/")));
  const contents = await Promise.all(
    paths.sort().map(async (path) => [path, await readFile(path, "utf8")]),
  );
  return Object.fromEntries(contents) as Record<string, string>;
}

describe("create: a repository with more than the files of GitHub", () => {
  it.each(REFUSALS)(
    "refuses %s, names it and writes nothing",
    async (_name, committed, change, named) => {
      await initialise(dir, committed);
      await change();
      const before = await filesOutsideGit();
      await expect(create(options())).rejects.toThrow(
        `Directory ${dir} exists and is not empty (${named})`,
      );
      expect(commands).toEqual([]);
      expect(await filesOutsideGit()).toEqual(before);
      await expectSameRemoteAndBranch();
    },
  );

  it("refuses a README.md without a repository", async () => {
    await mkdir(dir);
    await writeFile(join(dir, "README.md"), "my draft\n");
    await expect(create(options())).rejects.toThrow(
      `Directory ${dir} exists and is not empty (README.md)`,
    );
    expect(await text("README.md")).toBe("my draft\n");
  });

  it("refuses a committed README.md in a folder of another repository", async () => {
    await initialise(tmp, {});
    await mkdir(dir);
    await writeFile(join(dir, "README.md"), "my draft\n");
    await git(tmp, "add", "-A");
    await git(tmp, "commit", "-q", "-m", "Initial commit");
    await expect(create(options())).rejects.toThrow(
      `Directory ${dir} exists and is not empty (README.md)`,
    );
    expect(await names(dir)).toEqual(["README.md"]);
  });

  it("a README.md changed during the questions is refused and keeps the change", async () => {
    await initialise(dir, GITHUB_FILES);
    let asked = 0;
    const prompter: Prompter = {
      ask: async (_question, fallback) => {
        asked += 1;
        await writeFile(join(dir, "README.md"), "my draft\n");
        return fallback;
      },
      confirm: async (_question, fallback) => fallback,
      select: async () => ["en"],
    };
    await expect(
      create(options({ yes: false, install: false, prompter })),
    ).rejects.toThrow(`Directory ${dir} exists and is not empty (README.md)`);
    expect(asked).toBeGreaterThan(0);
    expect(await text("README.md")).toBe("my draft\n");
    expect(await names(dir)).toEqual([
      ".git",
      ".gitignore",
      "LICENSE",
      "README.md",
    ]);
  });

  it.each([
    ["an empty .git folder", "folder", false],
    ["a .git file that points nowhere", "file", false],
    ["an empty .git folder inside another repository", "folder", true],
  ])("%s stops create before it writes", async (_name, kind, inside) => {
    if (inside) {
      await initialise(tmp, GITHUB_FILES);
    }
    await mkdir(dir);
    if (kind === "folder") {
      await mkdir(join(dir, ".git"));
    } else {
      await writeFile(join(dir, ".git"), "gitdir: /nowhere/at/all\n");
    }
    await expect(create(options())).rejects.toThrow(".git");
    expect(commands).toEqual([]);
    expect(await names(dir)).toEqual([".git"]);
  });

  it.each([
    ["a run that would finish", false, false],
    ["a run whose assembly would fail", true, false],
    ["a run inside another repository", false, true],
  ])(
    "a .git link to a missing path stops %s and keeps every file",
    async (_name, broken, inside) => {
      if (broken) {
        await breakAssembly();
      }
      if (inside) {
        await initialise(tmp, GITHUB_FILES);
      }
      await mkdir(dir);
      await symlink("../missing/.git", join(dir, ".git"));
      await writeFile(join(dir, "README.md"), "my draft\n");
      await writeFile(join(dir, "LICENSE"), "my license\n");
      const failure = await create(options()).then(
        () => null,
        (error: Error) => error.message,
      );
      expect(await names(dir)).toEqual([".git", "LICENSE", "README.md"]);
      expect(await text("README.md")).toBe("my draft\n");
      expect(await text("LICENSE")).toBe("my license\n");
      expect(await readlink(join(dir, ".git"))).toBe("../missing/.git");
      expect(failure).toBe(unreadableGit());
      expect(commands).toEqual([]);
    },
  );

  it("a repository whose index git cannot read is refused and keeps the changed README.md", async () => {
    await initialise(dir, GITHUB_FILES);
    await writeFile(join(dir, "README.md"), "my draft\n");
    await writeFile(join(dir, ".git", "index"), "garbage");
    await expect(create(options())).rejects.toThrow(unreadableGit());
    expect(commands).toEqual([]);
    expect(await filesOutsideGit()).toEqual({
      [join(dir, ".gitignore")]: "private/\n",
      [join(dir, "LICENSE")]: "the user's license\n",
      [join(dir, "README.md")]: "my draft\n",
    });
  });
});

describe("create: a failed run in a cloned repository", () => {
  it("a failed assembly removes its files and brings the three files back", async () => {
    await initialise(dir, GITHUB_FILES);
    await breakAssembly();
    await expect(create(options())).rejects.toThrow(
      "malformed region gato:modules",
    );
    expect(await names(dir)).toEqual([
      ".git",
      ".gitignore",
      "LICENSE",
      "README.md",
    ]);
    expect(await text("README.md")).toBe("# the user's readme\n");
    expect(await text(".gitignore")).toBe("private/\n");
    expect(await text("LICENSE")).toBe("the user's license\n");
    expect(await git(dir, "status", "--porcelain", "--ignored")).toBe("");
    expect(await subjects(dir)).toEqual(["Initial commit"]);
    await expectSameRemoteAndBranch();
  });

  it("a failed assembly in a repository without commits leaves only its .git", async () => {
    await initialise(dir, {});
    await breakAssembly();
    await expect(create(options())).rejects.toThrow(
      "malformed region gato:modules",
    );
    expect(await names(dir)).toEqual([".git"]);
    await expectSameRemoteAndBranch();
  });

  it("a failed assembly in a linked worktree keeps its .git file", async () => {
    const main = join(tmp, "main-checkout");
    await initialise(main, GITHUB_FILES);
    await git(main, "worktree", "add", "-q", "-b", "feature", dir);
    await breakAssembly();
    await expect(create(options())).rejects.toThrow(
      "malformed region gato:modules",
    );
    expect(await git(dir, "status", "--porcelain", "--ignored")).toBe("");
    expect(await subjects(dir)).toEqual(["Initial commit"]);
  });

  it("a failed assembly gives README.md its content and its mode 755 back", async () => {
    await initialise(dir, {});
    const readme = join(dir, "README.md");
    await writeFile(readme, "# the user's readme\n");
    await chmod(readme, 0o755);
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "Initial commit");
    await breakAssembly();
    await expect(create(options())).rejects.toThrow(
      "malformed region gato:modules",
    );
    expect((await stat(readme)).mode & 0o777).toBe(0o755);
    expect(await text("README.md")).toBe("# the user's readme\n");
    expect(await git(dir, "status", "--porcelain", "--ignored")).toBe("");
  });

  it("a clean-up that fails half way has the old files back and reports the failed assembly", async () => {
    await initialise(dir, GITHUB_FILES);
    await breakAssembly();
    removals.failsAt = 2;
    await expect(create(options())).rejects.toThrow(
      "malformed region gato:modules",
    );
    const left = await names(dir);
    expect(left).toEqual(
      expect.arrayContaining([".git", ".gitignore", "LICENSE", "README.md"]),
    );
    expect(left.length).toBeGreaterThan(4);
    expect(await text("README.md")).toBe("# the user's readme\n");
    expect(await text(".gitignore")).toBe("private/\n");
    expect(await subjects(dir)).toEqual(["Initial commit"]);
    await expectSameRemoteAndBranch();
  });

  it("a failed npm install keeps the remote and the history and makes no commit", async () => {
    await initialise(dir, GITHUB_FILES);
    const runner = async (command: string) => {
      commands.push(command);
      throw new Error("npm install exited with code 1");
    };
    await expect(create(options({ runner }))).rejects.toThrow(
      `Project created at ${dir}, but npm install failed`,
    );
    expect(commands).toEqual(["npm"]);
    expect(await subjects(dir)).toEqual(["Initial commit"]);
    expect(await git(dir, "show", "HEAD:README.md")).toBe(
      "# the user's readme",
    );
    await expectSameRemoteAndBranch();
  });
});
