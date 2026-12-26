import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runDevLocal } from "../run";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readdir: vi.fn(actual.readdir),
    rm: vi.fn(actual.rm),
  };
});

const refusedPostgres =
  "volumes/postgres is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.";
const refusedVolumes =
  "volumes is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.";

const downWithVolumes = ["-p", "gato-project-local", "down", "-v"];
const down = ["-p", "gato-project-local", "down"];

const failure = (code: string) =>
  Object.assign(new Error(`${code}: operation failed`), { code });

let root: string;
let outside: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dev-local-reset-"));
  outside = mkdtempSync(join(tmpdir(), "dev-local-outside-"));
  mkdirSync(join(root, ".gato"));
  writeFileSync(
    join(root, ".gato/state.json"),
    JSON.stringify({ modules: {} }),
  );
  writeFileSync(join(root, ".env.example"), "A=1\n");
  writeFileSync(join(outside, "keep.txt"), "outside data");
});

afterEach(() => {
  vi.mocked(readdir).mockReset();
  vi.mocked(rm).mockReset();
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const addData = (folder: string) => {
  mkdirSync(join(root, folder, "nested"), { recursive: true });
  writeFileSync(join(root, folder, "nested/data"), "local data");
};

const hasData = (folder: string) =>
  existsSync(join(root, folder, "nested/data"));

const contents = (folder: string) => readdirSync(join(root, folder));

const makeDeps = (
  composeExit: (args: string[]) => number = () => 0,
  answer = "n",
) => ({
  root,
  slug: "gato-project",
  env: {} as Record<string, string | undefined>,
  isFree: vi.fn(async () => true),
  dockerRunning: vi.fn(async () => true),
  containersUsing: vi.fn<(path: string) => Promise<string[]>>(async () => []),
  compose: vi.fn<
    (args: string[], env?: Record<string, string>) => Promise<number>
  >(async (args) => composeExit(args)),
  databaseIsEmpty: vi.fn(async () => true),
  schema: vi.fn<(args: string[]) => Promise<number>>(async () => 0),
  start: vi.fn<(children: { name: string }[]) => Promise<number>>(
    async () => 130,
  ),
  ask: vi.fn<(question: string) => Promise<string>>(async () => answer),
  log: vi.fn<(message: string) => void>(),
  error: vi.fn<(message: string) => void>(),
  loadConfig: async () => ({}),
});

const composeCalls = (deps: ReturnType<typeof makeDeps>) =>
  deps.compose.mock.calls.map(([args]) => args);

describe("runDevLocal --reset with local data", () => {
  it("deletes the data after Compose is down and says which folders it emptied", async () => {
    addData("volumes/postgres");
    addData("volumes/redis");
    const duringCompose: boolean[] = [];
    const deps = makeDeps(() => {
      duringCompose.push(hasData("volumes/postgres"), hasData("volumes/redis"));
      return 0;
    });

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(contents("volumes/postgres")).toEqual([]);
    expect(contents("volumes/redis")).toEqual([]);
    expect(duringCompose).toEqual([true, true]);
    expect(composeCalls(deps)).toEqual([downWithVolumes]);
    expect(deps.log.mock.calls).toEqual([
      ["Deleted the local data in volumes/postgres, volumes/redis."],
    ]);
    expect(deps.error).not.toHaveBeenCalled();
    expect(code).toBe(0);
  });

  it("deletes the data after the answer y", async () => {
    addData("volumes/postgres");
    const deps = makeDeps(() => 0, "y");

    const code = await runDevLocal(["--reset"], deps);

    expect(contents("volumes/postgres")).toEqual([]);
    expect(code).toBe(0);
  });

  it("keeps other folders in volumes and other project files", async () => {
    addData("volumes/postgres");
    addData("volumes/meili");
    addData("storage");
    const deps = makeDeps();

    await runDevLocal(["--reset", "--yes"], deps);

    expect(contents("volumes/postgres")).toEqual([]);
    expect(hasData("volumes/meili")).toBe(true);
    expect(hasData("storage")).toBe(true);
    expect(existsSync(join(root, ".gato/state.json"))).toBe(true);
  });

  it("keeps the data and does not call Compose after the answer n", async () => {
    addData("volumes/postgres");
    const deps = makeDeps(() => 0, "n");

    const code = await runDevLocal(["--reset"], deps);

    expect(code).toBe(1);
    expect(hasData("volumes/postgres")).toBe(true);
    expect(deps.compose).not.toHaveBeenCalled();
  });

  it("keeps the data when Compose fails to go down", async () => {
    addData("volumes/postgres");
    const deps = makeDeps(() => 1);

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(code).toBe(1);
    expect(hasData("volumes/postgres")).toBe(true);
    expect(deps.log).not.toHaveBeenCalled();
    expect(composeCalls(deps)).toEqual([downWithVolumes]);
  });

  it("only takes Compose down without a volumes folder", async () => {
    const deps = makeDeps();

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(code).toBe(0);
    expect(composeCalls(deps)).toEqual([downWithVolumes]);
    expect(deps.log).not.toHaveBeenCalled();
    expect(deps.error).not.toHaveBeenCalled();
  });

  it("keeps the data with --down", async () => {
    addData("volumes/postgres");
    const deps = makeDeps();

    const code = await runDevLocal(["--down"], deps);

    expect(code).toBe(0);
    expect(hasData("volumes/postgres")).toBe(true);
    expect(composeCalls(deps)).toEqual([down]);
  });
});

describe("runDevLocal --reset with a link in place of a data folder", () => {
  it.each([[["--reset"]], [["--reset", "--yes"]]])(
    "refuses a linked volumes/postgres before the question and Compose with %j",
    async (argv) => {
      addData("volumes/redis");
      symlinkSync(outside, join(root, "volumes/postgres"));
      const deps = makeDeps(() => 0, "y");

      const code = await runDevLocal(argv, deps);

      expect(code).toBe(1);
      expect(deps.error.mock.calls).toEqual([[refusedPostgres]]);
      expect(deps.ask).not.toHaveBeenCalled();
      expect(deps.compose).not.toHaveBeenCalled();
      expect(deps.log).not.toHaveBeenCalled();
      expect(hasData("volumes/redis")).toBe(true);
      expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe(
        "outside data",
      );
    },
  );

  it("refuses a linked volumes folder and keeps the data behind it", async () => {
    mkdirSync(join(outside, "postgres"));
    writeFileSync(join(outside, "postgres/PG_VERSION"), "16");
    symlinkSync(outside, join(root, "volumes"));
    const deps = makeDeps(() => 0, "y");

    const code = await runDevLocal(["--reset"], deps);

    expect(code).toBe(1);
    expect(deps.error.mock.calls).toEqual([[refusedVolumes]]);
    expect(deps.ask).not.toHaveBeenCalled();
    expect(deps.compose).not.toHaveBeenCalled();
    expect(readFileSync(join(outside, "postgres/PG_VERSION"), "utf8")).toBe(
      "16",
    );
  });

  it("refuses volumes/postgres that becomes a link while Compose goes down", async () => {
    addData("volumes/postgres");
    addData("volumes/redis");
    const deps = makeDeps(() => {
      rmSync(join(root, "volumes/postgres"), { recursive: true });
      symlinkSync(outside, join(root, "volumes/postgres"));
      return 0;
    });

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(readdirSync(outside)).toEqual(["keep.txt"]);
    expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe(
      "outside data",
    );
    expect(hasData("volumes/redis")).toBe(true);
    expect(deps.error.mock.calls).toEqual([[refusedPostgres]]);
    expect(code).toBe(1);
    expect(composeCalls(deps)).toEqual([downWithVolumes]);
    expect(deps.log).not.toHaveBeenCalled();
  });
});

describe("runDevLocal --reset when the host may not delete the data", () => {
  const containerDelete = () => [
    "-p",
    "gato-project-local",
    "run",
    "--rm",
    "--no-deps",
    "-T",
    "--user",
    "0:0",
    "--entrypoint",
    "sh",
    "-v",
    `${root}:/project`,
    "db",
    "-c",
    'if grep " /project/volumes/" /proc/self/mountinfo; then echo "Another folder is mounted inside the local data: unmount it first." >&2; exit 1; fi; find "$@" -mindepth 1 -delete',
    "sh",
    "/project/volumes/postgres",
    "/project/volumes/uploads",
  ];

  beforeEach(() => {
    addData("volumes/postgres");
    addData("volumes/uploads");
  });

  it.each(["EACCES", "EPERM"])(
    "deletes the data in a one-off db container after %s and removes its network",
    async (code) => {
      vi.mocked(readdir).mockRejectedValue(failure(code));
      const deps = makeDeps();

      const exitCode = await runDevLocal(["--reset", "--yes"], deps);

      expect(composeCalls(deps)).toEqual([
        downWithVolumes,
        containerDelete(),
        down,
      ]);
      expect(deps.log.mock.calls).toEqual([
        ["Deleted the local data in volumes/postgres, volumes/uploads."],
      ]);
      expect(deps.error).not.toHaveBeenCalled();
      expect(exitCode).toBe(0);
    },
  );

  it("reports the folders to delete by hand when the container fails, and still goes down", async () => {
    vi.mocked(readdir).mockRejectedValue(failure("EACCES"));
    const deps = makeDeps((args) => (args.includes("run") ? 1 : 0));

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(composeCalls(deps)).toEqual([
      downWithVolumes,
      containerDelete(),
      down,
    ]);
    expect(deps.error.mock.calls).toEqual([
      [
        "Deleting the local data failed (see the output above). Delete the contents of volumes/postgres, volumes/uploads yourself.",
      ],
    ]);
    expect(deps.log).not.toHaveBeenCalled();
    expect(code).toBe(1);
  });

  it("exits 1 when the last down fails and still reports the data as deleted", async () => {
    vi.mocked(readdir).mockRejectedValue(failure("EACCES"));
    const deps = makeDeps((args) => (args.at(-1) === "down" ? 1 : 0));

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(composeCalls(deps)).toEqual([
      downWithVolumes,
      containerDelete(),
      down,
    ]);
    expect(deps.log.mock.calls).toEqual([
      ["Deleted the local data in volumes/postgres, volumes/uploads."],
    ]);
    expect(code).toBe(1);
  });

  it("reports any other host error and starts no container", async () => {
    vi.mocked(rm).mockRejectedValue(failure("EIO"));
    const deps = makeDeps();

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(code).toBe(1);
    expect(deps.error.mock.calls).toEqual([["EIO: operation failed"]]);
    expect(composeCalls(deps)).toEqual([downWithVolumes]);
    expect(deps.log).not.toHaveBeenCalled();
  });
});

describe("runDevLocal --reset while a container uses the data", () => {
  beforeEach(() => {
    addData("volumes/postgres");
    addData("volumes/redis");
  });

  const usedAfterDown = (folder: string, names: string[]) => {
    const deps = makeDeps();
    deps.containersUsing.mockImplementation(async (path) =>
      deps.compose.mock.calls.length > 0 && path === `${root}/${folder}`
        ? names
        : [],
    );
    return deps;
  };

  it("keeps all data when a container still uses the second folder after Compose is down", async () => {
    const deps = usedAfterDown("volumes/redis", ["gatojs-redis-1"]);

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(hasData("volumes/postgres")).toBe(true);
    expect(hasData("volumes/redis")).toBe(true);
    expect(deps.error.mock.calls).toEqual([
      [
        "volumes/redis is used by a running container (gatojs-redis-1). Stop it and run the command again.",
      ],
    ]);
    expect(code).toBe(1);
    expect(composeCalls(deps)).toEqual([downWithVolumes]);
    expect(deps.log).not.toHaveBeenCalled();
  });

  it("names every container that uses the folder", async () => {
    const deps = usedAfterDown("volumes/postgres", ["other-db-1", "third-db"]);

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(hasData("volumes/postgres")).toBe(true);
    expect(deps.error.mock.calls).toEqual([
      [
        "volumes/postgres is used by a running container (other-db-1, third-db). Stop it and run the command again.",
      ],
    ]);
    expect(code).toBe(1);
  });

  it("deletes the data when only the project's own containers used it before Compose went down", async () => {
    const deps = makeDeps();
    deps.containersUsing.mockImplementation(async () =>
      deps.compose.mock.calls.length === 0 ? ["gato-project-local-db-1"] : [],
    );

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(deps.error).not.toHaveBeenCalled();
    expect(contents("volumes/postgres")).toEqual([]);
    expect(contents("volumes/redis")).toEqual([]);
    expect(code).toBe(0);
  });

  it("keeps the data when the running containers cannot be listed", async () => {
    const deps = makeDeps();
    deps.containersUsing.mockRejectedValue(new Error("docker ps failed"));

    const code = await runDevLocal(["--reset", "--yes"], deps);

    expect(hasData("volumes/postgres")).toBe(true);
    expect(hasData("volumes/redis")).toBe(true);
    expect(deps.error.mock.calls).toEqual([["docker ps failed"]]);
    expect(code).toBe(1);
    expect(composeCalls(deps)).toEqual([downWithVolumes]);
    expect(deps.log).not.toHaveBeenCalled();
  });
});
