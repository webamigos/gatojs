import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  enclosingRepository,
  type GitRunner,
} from "../enclosing-repository.js";
import { createRepository, gitOutput, isolatedGit } from "./git-fixture.js";

let base: string;
let homeDir: string;

beforeEach(async () => {
  base = await realpath(await mkdtemp(join(tmpdir(), "create-gato-app-repo-")));
  homeDir = join(base, "home");
  await mkdir(homeDir);
});

afterEach(async () => {
  await rm(base, { recursive: true, force: true });
});

const realGit: GitRunner = async (args, cwd) => {
  const { code, stdout } = await isolatedGit(args, cwd);
  return { code, stdout };
};

function lookup(projectDir: string, runGit: GitRunner = realGit) {
  return enclosingRepository({ projectDir, homeDir, runGit });
}

function countingGit(): { runGit: GitRunner; calls: string[][] } {
  const calls: string[][] = [];
  return {
    calls,
    runGit: async (args, cwd) => {
      calls.push(args);
      return realGit(args, cwd);
    },
  };
}

describe("enclosingRepository: the repository around the target", () => {
  it("gives the root and the folder for a target directly in the repository", async () => {
    const repo = join(base, "acme");
    await createRepository(repo);
    await expect(lookup(join(repo, "frontend"))).resolves.toEqual({
      root: repo,
      prefix: "frontend",
      name: "acme",
    });
  });

  it("gives apps/web when the apps folder does not exist yet", async () => {
    const repo = join(base, "acme");
    await createRepository(repo);
    await expect(lookup(join(repo, "apps", "web"))).resolves.toEqual({
      root: repo,
      prefix: "apps/web",
      name: "acme",
    });
  });

  it("gives apps/web when the empty target folder already exists", async () => {
    const repo = join(base, "acme");
    await createRepository(repo);
    await mkdir(join(repo, "apps", "web"), { recursive: true });
    await expect(lookup(join(repo, "apps", "web"))).resolves.toEqual({
      root: repo,
      prefix: "apps/web",
      name: "acme",
    });
  });

  it("keeps spaces in the root and in the prefix", async () => {
    const repo = join(base, "Acme Portal");
    await createRepository(repo);
    await expect(lookup(join(repo, "my apps", "web"))).resolves.toEqual({
      root: repo,
      prefix: "my apps/web",
      name: "Acme Portal",
    });
  });

  it("keeps a line break in the name of the repository's folder", async () => {
    const repo = join(base, "acme\nportal");
    await createRepository(repo);
    await expect(lookup(join(repo, "frontend"))).resolves.toEqual({
      root: repo,
      prefix: "frontend",
      name: "acme\nportal",
    });
  });

  it("finds a repository without any commit", async () => {
    const repo = join(base, "acme");
    await mkdir(repo);
    await gitOutput(["init", "-q"], repo);
    await expect(lookup(join(repo, "frontend"))).resolves.toEqual({
      root: repo,
      prefix: "frontend",
      name: "acme",
    });
  });

  it("the nearest of two nested repositories wins", async () => {
    const outer = join(base, "outer");
    const inner = join(outer, "inner");
    await createRepository(outer);
    await createRepository(inner);
    await expect(lookup(join(inner, "apps", "web"))).resolves.toEqual({
      root: inner,
      prefix: "apps/web",
      name: "inner",
    });
  });

  it("a .git file of a worktree counts", async () => {
    const repo = join(base, "acme");
    const worktree = join(base, "acme-worktree");
    await createRepository(repo);
    await gitOutput(["worktree", "add", "-q", worktree], repo);
    await expect(lookup(join(worktree, "frontend"))).resolves.toEqual({
      root: worktree,
      prefix: "frontend",
      name: "acme",
    });
  });
});

describe("enclosingRepository: repositories that do not count", () => {
  it("a repository whose root is the home folder gives null", async () => {
    await createRepository(homeDir);
    await expect(lookup(join(homeDir, "work", "frontend"))).resolves.toBeNull();
  });

  it("a repository below a home folder that is a repository itself counts", async () => {
    await createRepository(homeDir);
    const repo = join(homeDir, "acme");
    await createRepository(repo);
    await expect(lookup(join(repo, "frontend"))).resolves.toEqual({
      root: repo,
      prefix: "frontend",
      name: "acme",
    });
  });

  it.each(["sandbox/\n", "/sandbox/web\n", "web\n"])(
    "a target ignored by the .gitignore line %j gives null",
    async (gitignore) => {
      const repo = join(base, "acme");
      await createRepository(repo, { ".gitignore": gitignore });
      await mkdir(join(repo, "sandbox"));
      await expect(lookup(join(repo, "sandbox", "web"))).resolves.toBeNull();
    },
  );

  it.each([
    ["frontend/\n", "frontend"],
    ["apps/web/\n", "apps/web"],
    ["apps/\n", "apps/web"],
  ])(
    "the folder rule %j ignores the target %s that does not exist yet",
    async (gitignore, target) => {
      const repo = join(base, "acme");
      await createRepository(repo, { ".gitignore": gitignore });
      await expect(lookup(join(repo, target))).resolves.toBeNull();
    },
  );

  it("a home folder given through a symlink is still the home folder", async () => {
    const realHome = join(base, "real-home");
    await createRepository(realHome);
    await symlink(realHome, join(base, "linked-home"));
    homeDir = join(base, "linked-home");
    await expect(lookup(join(realHome, "frontend"))).resolves.toBeNull();
    await expect(lookup(join(homeDir, "frontend"))).resolves.toBeNull();
  });

  it("a home folder that does not exist does not hide the repository", async () => {
    const repo = join(base, "acme");
    await createRepository(repo);
    homeDir = join(base, "missing-home");
    await expect(lookup(join(repo, "frontend"))).resolves.toEqual({
      root: repo,
      prefix: "frontend",
      name: "acme",
    });
  });

  it("a repository that ignores another folder counts", async () => {
    const repo = join(base, "acme");
    await createRepository(repo, { ".gitignore": "sandbox/\n" });
    await expect(lookup(join(repo, "frontend"))).resolves.toEqual({
      root: repo,
      prefix: "frontend",
      name: "acme",
    });
  });
});

describe("enclosingRepository: no repository", () => {
  it("without .git above the target gives null and never runs git", async () => {
    const { runGit, calls } = countingGit();
    await mkdir(join(base, "work"));
    await expect(
      lookup(join(base, "work", "apps", "web"), runGit),
    ).resolves.toBeNull();
    expect(calls).toEqual([]);
  });

  it("a .git entry of the target itself does not count", async () => {
    const { runGit, calls } = countingGit();
    await createRepository(join(base, "work", "frontend"));
    await expect(
      lookup(join(base, "work", "frontend"), runGit),
    ).resolves.toBeNull();
    expect(calls).toEqual([]);
  });

  it("a repository next to the target does not count", async () => {
    const { runGit, calls } = countingGit();
    await createRepository(join(base, "work", "backend"));
    await expect(
      lookup(join(base, "work", "frontend"), runGit),
    ).resolves.toBeNull();
    expect(calls).toEqual([]);
  });
});

describe("enclosingRepository: git failing", () => {
  it.each([128, 127, 1])(
    "every git command exiting with %i gives null",
    async (code) => {
      const repo = join(base, "acme");
      await createRepository(repo);
      await expect(
        lookup(join(repo, "frontend"), async () => ({ code, stdout: "" })),
      ).resolves.toBeNull();
    },
  );

  it.each([
    ["an error exit with a printed root", 128, "/somewhere/acme\n"],
    ["a success without output", 0, ""],
  ])(
    "%s of git rev-parse gives null although the target is not ignored",
    async (_name, code, stdout) => {
      const repo = join(base, "acme");
      await createRepository(repo);
      await expect(
        lookup(join(repo, "frontend"), async (args) =>
          args.includes("check-ignore")
            ? { code: 1, stdout: "" }
            : { code, stdout },
        ),
      ).resolves.toBeNull();
    },
  );

  it("git check-ignore exiting with an error gives null", async () => {
    const repo = join(base, "acme");
    await createRepository(repo);
    await expect(
      lookup(join(repo, "frontend"), async (args, cwd) =>
        args.includes("check-ignore")
          ? { code: 128, stdout: "" }
          : realGit(args, cwd),
      ),
    ).resolves.toBeNull();
  });

  it("a .git file that points nowhere gives null", async () => {
    const repo = join(base, "acme");
    await mkdir(repo);
    await writeFile(join(repo, ".git"), "gitdir: /nonexistent/gitdir\n");
    await expect(lookup(join(repo, "frontend"))).resolves.toBeNull();
  });
});

describe("enclosingRepository: a symlink in the path of the target", () => {
  it("a link to the repository gives the same root and prefix", async () => {
    const repo = join(base, "acme");
    await createRepository(repo);
    await symlink(repo, join(base, "link"));
    await expect(lookup(join(base, "link", "apps", "web"))).resolves.toEqual({
      root: repo,
      prefix: "apps/web",
      name: "acme",
    });
  });

  it("a link above the repository gives the same root and prefix", async () => {
    const repo = join(base, "work", "acme");
    await createRepository(repo);
    await symlink(join(base, "work"), join(base, "link"));
    await expect(
      lookup(join(base, "link", "acme", "apps", "web")),
    ).resolves.toEqual({ root: repo, prefix: "apps/web", name: "acme" });
  });

  it("a link from outside to a folder inside the repository gives the same root and prefix", async () => {
    const repo = join(base, "acme");
    await createRepository(repo);
    await mkdir(join(repo, "apps"));
    await symlink(join(repo, "apps"), join(base, "link"));
    await expect(lookup(join(base, "link", "web"))).resolves.toEqual({
      root: repo,
      prefix: "apps/web",
      name: "acme",
    });
  });

  it("a link to the home folder that is a repository still gives null", async () => {
    await createRepository(homeDir);
    await symlink(homeDir, join(base, "link"));
    await expect(lookup(join(base, "link", "frontend"))).resolves.toBeNull();
  });

  it("a link from outside to an ignored folder still gives null", async () => {
    const repo = join(base, "acme");
    await createRepository(repo, { ".gitignore": "/sandbox/\n" });
    await mkdir(join(repo, "sandbox"));
    await symlink(join(repo, "sandbox"), join(base, "link"));
    await expect(lookup(join(base, "link", "web"))).resolves.toBeNull();
  });
});

describe("enclosingRepository: the name", () => {
  it("a linked worktree has the name of the main checkout", async () => {
    const repo = join(base, "acme");
    const worktree = join(base, "acme-feature");
    await createRepository(repo);
    await gitOutput(["worktree", "add", "-q", worktree], repo);
    await expect(lookup(join(worktree, "apps", "web"))).resolves.toEqual({
      root: worktree,
      prefix: "apps/web",
      name: "acme",
    });
  });

  it("a submodule has the name of its own folder", async () => {
    const library = join(base, "library");
    const repo = join(base, "acme");
    await createRepository(library);
    await createRepository(repo);
    await gitOutput(
      [
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        "-q",
        library,
        "portal",
      ],
      repo,
    );
    await expect(lookup(join(repo, "portal", "frontend"))).resolves.toEqual({
      root: join(repo, "portal"),
      prefix: "frontend",
      name: "portal",
    });
  });

  it("a worktree of a bare repository has the name of its own folder", async () => {
    const repo = join(base, "acme");
    const bare = join(base, "storage.git");
    const worktree = join(base, "portal");
    await createRepository(repo);
    await gitOutput(["clone", "-q", "--bare", repo, bare], base);
    await gitOutput(["worktree", "add", "-q", worktree], bare);
    await expect(lookup(join(worktree, "frontend"))).resolves.toEqual({
      root: worktree,
      prefix: "frontend",
      name: "portal",
    });
  });
});
