import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import type { GatoState, ModuleManifest } from "../../manifest/schema.js";
import { writeState } from "../../manifest/state.js";
import { doctorJobs } from "../doctor.js";

const NOW = 1_000_000;
const SCHEDULES_SOURCE = "export const schedules = defineSchedules({});\n";
const NO_SCHEDULES_SOURCE = "export const jobs = defineJobs({});\n";

function manifest(name: string): ModuleManifest {
  return {
    name,
    version: "0.1.0",
    description: name,
    requires: [],
    files: ["src/**"],
    dependencies: {},
    devDependencies: {},
    env: [],
    schemaRelations: [],
    compose: null,
    selfhostCompose: null,
    ciSteps: null,
    workspaces: [],
    scripts: {},
    verify: null,
  };
}

function stateWith(options: { jobs: boolean; slug?: string }): GatoState {
  return {
    kitVersion: "0.1.0",
    kitRepo: "https://github.com/webamigos/wa-kit.git",
    kitFormat: 13,
    project: { name: "App", slug: options.slug ?? "app" },
    locales: ["pl", "en"],
    defaultLocale: "pl",
    modules: {
      core: { version: "0.1.0", manifest: manifest("core"), files: {} },
      ...(options.jobs
        ? { jobs: { version: "0.1.0", manifest: manifest("jobs"), files: {} } }
        : {}),
    },
    projectModules: {},
    ejected: {},
  };
}

async function writeProjectFile(
  dir: string,
  relative: string,
  content: string,
): Promise<void> {
  await mkdir(dirname(join(dir, relative)), { recursive: true });
  await writeFile(join(dir, relative), content);
}

const NOT_INSTALLED_LINE = (file: string) =>
  `jobs: ${file} declares schedules, but the jobs module is not installed (add it with npx gato add jobs)`;

describe("doctorJobs", () => {
  let log: ReturnType<typeof vi.fn<(line: string) => void>>;
  let probe: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    log = vi.fn<(line: string) => void>();
    probe = vi.fn(async () => ({
      status: "ok" as const,
      heartbeats: [
        { id: "w1", lastBeatAt: NOW },
        { id: "w2", lastBeatAt: NOW - 1 },
      ],
    }));
  });

  afterEach(async () => {
    await removeTempDirs();
  });

  function logged(): string[] {
    return log.mock.calls.map(([line]) => line);
  }

  async function run(
    dir: string,
    env: Record<string, string | undefined> = {},
  ) {
    return doctorJobs({ projectDir: dir, log, env, now: NOW, probe });
  }

  it("prints jobs: nothing to check when jobs is not installed and no file declares schedules", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: false }));
    await writeProjectFile(dir, "src/features/x/jobs.ts", NO_SCHEDULES_SOURCE);

    const result = await run(dir, { REDIS_URL: "redis://localhost:6379" });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toEqual(["jobs: nothing to check"]);
    expect(probe).not.toHaveBeenCalled();
  });

  it("reports a feature jobs file that declares schedules when jobs is not installed", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: false }));
    await writeProjectFile(dir, "src/features/x/jobs.ts", SCHEDULES_SOURCE);

    const result = await run(dir, { REDIS_URL: "redis://localhost:6379" });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toEqual([NOT_INSTALLED_LINE("src/features/x/jobs.ts")]);
    expect(probe).not.toHaveBeenCalled();
  });

  it("lists schedule files sorted, including src/gato.config.ts", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: false }));
    await writeProjectFile(
      dir,
      "src/gato.config.ts",
      "export default defineGatoConfig({ schedules: {} })\n",
    );
    await writeProjectFile(dir, "src/features/b/jobs.ts", SCHEDULES_SOURCE);
    await writeProjectFile(dir, "src/features/a/jobs.ts", SCHEDULES_SOURCE);
    await writeProjectFile(dir, "src/features/c/jobs.ts", NO_SCHEDULES_SOURCE);

    await run(dir);

    expect(logged()).toEqual([
      NOT_INSTALLED_LINE("src/features/a/jobs.ts"),
      NOT_INSTALLED_LINE("src/features/b/jobs.ts"),
      NOT_INSTALLED_LINE("src/gato.config.ts"),
    ]);
  });

  it("ignores a comment-only mention of schedules in a jobs file", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: false }));
    await writeProjectFile(
      dir,
      "src/features/x/jobs.ts",
      "// schedules go here\n",
    );

    await run(dir);

    expect(logged()).toEqual(["jobs: nothing to check"]);
  });

  it("ignores a jobs file nested deeper than src/features/<name>/", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: false }));
    await writeProjectFile(
      dir,
      "src/features/x/deep/jobs.ts",
      SCHEDULES_SOURCE,
    );

    await run(dir);

    expect(logged()).toEqual(["jobs: nothing to check"]);
  });

  it("reports the missing REDIS_URL when jobs is installed and skips the probe", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));

    const result = await run(dir);

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toEqual([
      "jobs: REDIS_URL is not set, skipped the worker check",
    ]);
    expect(probe).not.toHaveBeenCalled();
  });

  it("treats a blank REDIS_URL as missing", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));

    await run(dir, { REDIS_URL: "   " });

    expect(logged()).toEqual([
      "jobs: REDIS_URL is not set, skipped the worker check",
    ]);
    expect(probe).not.toHaveBeenCalled();
  });

  it("probes with the REDIS_URL, the project slug as prefix and the given time, then counts workers", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true, slug: "my-shop" }));

    const result = await run(dir, { REDIS_URL: "redis://localhost:6379" });

    expect(result).toEqual({ exitCode: 0 });
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledWith(
      expect.objectContaining({
        projectDir: dir,
        redisUrl: "redis://localhost:6379",
        prefix: "my-shop",
        now: NOW,
      }),
    );
    expect(logged()).toEqual(["jobs: 2 workers running"]);
  });

  it("names the slug prefix in the no-worker line", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true, slug: "my-shop" }));
    probe.mockResolvedValue({ status: "ok", heartbeats: [] });

    await run(dir, { REDIS_URL: "redis://localhost:6379" });

    expect(logged()).toEqual([
      "jobs: no worker is running (no heartbeat under my-shop:workers:*): jobs are queued but nothing processes them",
    ]);
  });

  it("prefers JOBS_PREFIX from the environment over the project slug", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true, slug: "my-shop" }));
    probe.mockResolvedValue({ status: "ok", heartbeats: [] });

    await run(dir, {
      REDIS_URL: "redis://localhost:6379",
      JOBS_PREFIX: "custom",
    });

    expect(probe).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: "custom" }),
    );
    expect(logged()[0]).toContain("under custom:workers:*");
  });

  it("falls back to the slug when JOBS_PREFIX is blank", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true, slug: "my-shop" }));

    await run(dir, { REDIS_URL: "redis://localhost:6379", JOBS_PREFIX: "  " });

    expect(probe).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: "my-shop" }),
    );
  });

  it("reads REDIS_URL from .env when the environment lacks it", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));
    await writeProjectFile(
      dir,
      ".env",
      "OTHER=1\n# REDIS_URL=redis://commented:1\nREDIS_URL=redis://from-dotenv:6380\n",
    );

    await run(dir);

    expect(probe).toHaveBeenCalledWith(
      expect.objectContaining({ redisUrl: "redis://from-dotenv:6380" }),
    );
    expect(logged()).toEqual(["jobs: 2 workers running"]);
  });

  it("prefers REDIS_URL from the environment over .env", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));
    await writeProjectFile(dir, ".env", "REDIS_URL=redis://from-dotenv:6380\n");

    await run(dir, { REDIS_URL: "redis://from-env:6379" });

    expect(probe).toHaveBeenCalledWith(
      expect.objectContaining({ redisUrl: "redis://from-env:6379" }),
    );
  });

  it("does not use .env when it has no REDIS_URL", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));
    await writeProjectFile(dir, ".env", "OTHER=1\n");

    await run(dir);

    expect(logged()).toEqual([
      "jobs: REDIS_URL is not set, skipped the worker check",
    ]);
    expect(probe).not.toHaveBeenCalled();
  });

  it("works without a .env file", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));

    await expect(run(dir)).resolves.toEqual({ exitCode: 0 });
  });

  it("exits 0 and hides the password when Redis is unreachable", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));
    probe.mockResolvedValue({
      status: "unreachable",
      reason: "connect ECONNREFUSED 127.0.0.1:6379",
    });

    const result = await run(dir, {
      REDIS_URL: "redis://:pw@localhost:6379",
    });

    expect(result).toEqual({ exitCode: 0 });
    expect(logged()).toEqual([
      "jobs: cannot reach Redis at redis://localhost:6379: connect ECONNREFUSED 127.0.0.1:6379",
    ]);
  });

  it("exits 0 when no worker is running", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));
    probe.mockResolvedValue({ status: "ok", heartbeats: [] });

    await expect(
      run(dir, { REDIS_URL: "redis://localhost:6379" }),
    ).resolves.toEqual({ exitCode: 0 });
  });

  it("does not report schedule files when jobs is installed", async () => {
    const dir = await makeTempDir();
    await writeState(dir, stateWith({ jobs: true }));
    await writeProjectFile(dir, "src/features/x/jobs.ts", SCHEDULES_SOURCE);

    await run(dir, { REDIS_URL: "redis://localhost:6379" });

    expect(logged()).toEqual(["jobs: 2 workers running"]);
  });

  describe("with the jobs variables only in .env", () => {
    const DOTENV =
      "REDIS_URL=redis://h:6379\nREDIS_PASSWORD=from-dotenv\nJOBS_PREFIX=custom\n";

    async function shopWith(dotenv: string): Promise<string> {
      const dir = await makeTempDir();
      await writeState(dir, stateWith({ jobs: true, slug: "my-shop" }));
      await writeProjectFile(dir, ".env", dotenv);
      return dir;
    }

    it("probes with the URL, the password and the prefix from .env", async () => {
      const dir = await shopWith(DOTENV);

      await run(dir);

      expect(probe).toHaveBeenCalledTimes(1);
      expect(probe).toHaveBeenCalledWith({
        projectDir: dir,
        redisUrl: "redis://h:6379",
        password: "from-dotenv",
        prefix: "custom",
        now: NOW,
      });
    });

    it("prefers the password and the prefix of the process over .env", async () => {
      const dir = await shopWith(DOTENV);

      await run(dir, { REDIS_PASSWORD: "from-process", JOBS_PREFIX: "proc" });

      expect(probe).toHaveBeenCalledTimes(1);
      expect(probe).toHaveBeenCalledWith({
        projectDir: dir,
        redisUrl: "redis://h:6379",
        password: "from-process",
        prefix: "proc",
        now: NOW,
      });
    });

    it.each([
      ["empty", ""],
      ["whitespace", "  "],
    ])(
      "falls back to .env when the process has a blank password and prefix (%s)",
      async (_name, blank) => {
        const dir = await shopWith(DOTENV);

        await run(dir, { REDIS_PASSWORD: blank, JOBS_PREFIX: blank });

        expect(probe).toHaveBeenCalledTimes(1);
        expect(probe).toHaveBeenCalledWith({
          projectDir: dir,
          redisUrl: "redis://h:6379",
          password: "from-dotenv",
          prefix: "custom",
          now: NOW,
        });
      },
    );

    it("passes no password and uses the slug when both are blank in .env", async () => {
      const dir = await shopWith(
        "REDIS_URL=redis://h:6379\nREDIS_PASSWORD=\nJOBS_PREFIX=\n",
      );

      await run(dir);

      expect(probe).toHaveBeenCalledTimes(1);
      expect(probe.mock.calls[0]?.[0]).toStrictEqual({
        projectDir: dir,
        redisUrl: "redis://h:6379",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it("passes no password when the process has a blank one and .env has none", async () => {
      const dir = await shopWith("REDIS_URL=redis://h:6379\n");

      await run(dir, { REDIS_PASSWORD: "  " });

      expect(probe).toHaveBeenCalledTimes(1);
      expect(probe.mock.calls[0]?.[0]).toStrictEqual({
        projectDir: dir,
        redisUrl: "redis://h:6379",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it("names the prefix from .env when no worker is running", async () => {
      const dir = await shopWith(DOTENV);
      probe.mockResolvedValue({ status: "ok", heartbeats: [] });

      await run(dir);

      expect(logged()).toEqual([
        "jobs: no worker is running (no heartbeat under custom:workers:*): jobs are queued but nothing processes them",
      ]);
    });

    it("never prints the password from .env when Redis is unreachable", async () => {
      const dir = await shopWith(DOTENV);
      probe.mockResolvedValue({
        status: "unreachable",
        reason: "connect ECONNREFUSED h:6379",
      });

      await run(dir);

      expect(probe).toHaveBeenCalledWith(
        expect.objectContaining({ password: "from-dotenv" }),
      );
      expect(logged()).toEqual([
        "jobs: cannot reach Redis at redis://h:6379: connect ECONNREFUSED h:6379",
      ]);
      expect(logged().join("\n")).not.toContain("from-dotenv");
    });
  });

  describe("with a password in .env and an address that can come from elsewhere", () => {
    const DOTENV = "REDIS_URL=redis://h:6379\nREDIS_PASSWORD=from-dotenv\n";

    async function probedWith(
      dotenv: string,
      env: Record<string, string | undefined>,
    ): Promise<unknown> {
      const dir = await makeTempDir();
      await writeState(dir, stateWith({ jobs: true, slug: "my-shop" }));
      await writeProjectFile(dir, ".env", dotenv);

      await run(dir, env);

      expect(probe).toHaveBeenCalledTimes(1);
      const { projectDir, ...received } = probe.mock.calls[0]?.[0] as Record<
        string,
        unknown
      >;
      expect(projectDir).toBe(dir);
      return received;
    }

    it("uses the password of .env when the environment has neither variable", async () => {
      expect(await probedWith(DOTENV, {})).toStrictEqual({
        redisUrl: "redis://h:6379",
        password: "from-dotenv",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it("does not send the password of .env to another address from the environment", async () => {
      expect(
        await probedWith(DOTENV, { REDIS_URL: "redis://other:6379" }),
      ).toStrictEqual({
        redisUrl: "redis://other:6379",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it("does not fall back to the password of .env when the environment has another address and a blank password", async () => {
      expect(
        await probedWith(DOTENV, {
          REDIS_URL: "redis://other:6379",
          REDIS_PASSWORD: "  ",
        }),
      ).toStrictEqual({
        redisUrl: "redis://other:6379",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it("does not send a password of .env that has no address next to it", async () => {
      expect(
        await probedWith("REDIS_PASSWORD=from-dotenv\n", {
          REDIS_URL: "redis://other:6379",
        }),
      ).toStrictEqual({
        redisUrl: "redis://other:6379",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it("uses the password of .env when the environment repeats the address of .env", async () => {
      expect(
        await probedWith(DOTENV, { REDIS_URL: "redis://h:6379" }),
      ).toStrictEqual({
        redisUrl: "redis://h:6379",
        password: "from-dotenv",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it("uses the password of .env when the address in the environment is blank", async () => {
      expect(await probedWith(DOTENV, { REDIS_URL: "  " })).toStrictEqual({
        redisUrl: "redis://h:6379",
        password: "from-dotenv",
        prefix: "my-shop",
        now: NOW,
      });
    });

    it.each([["redis://h:6379"], ["redis://other:6379"]])(
      "uses the password of the environment with the address %s",
      async (redisUrl) => {
        expect(
          await probedWith(DOTENV, {
            REDIS_URL: redisUrl,
            REDIS_PASSWORD: "from-process",
          }),
        ).toStrictEqual({
          redisUrl,
          password: "from-process",
          prefix: "my-shop",
          now: NOW,
        });
      },
    );
  });
});
