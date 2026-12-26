import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyFolders, localDataFolders } from "../local-data";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    readdir: vi.fn(actual.readdir),
    rm: vi.fn(actual.rm),
  };
});

const refusedVolumes =
  "volumes is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.";

const refusedFolders: [string, string][] = [
  [
    "postgres",
    "volumes/postgres is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.",
  ],
  [
    "redis",
    "volumes/redis is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.",
  ],
  [
    "minio",
    "volumes/minio is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.",
  ],
  [
    "uploads",
    "volumes/uploads is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.",
  ],
];

const failure = (code: string) =>
  Object.assign(new Error(`${code}: operation failed`), { code });

const thrownMessage = (action: () => unknown) => {
  try {
    action();
  } catch (error) {
    return error instanceof Error ? error.message : "not an Error";
  }
  return "nothing thrown";
};

let root: string;
let outside: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "dev-local-data-"));
  outside = mkdtempSync(join(tmpdir(), "dev-local-outside-"));
  writeFileSync(join(outside, "keep.txt"), "outside data");
});

afterEach(() => {
  vi.mocked(readdir).mockReset();
  vi.mocked(rm).mockReset();
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

const makeFolder = (path: string) =>
  mkdirSync(join(root, path), { recursive: true });

const makeFile = (path: string, content = "data") =>
  writeFileSync(join(root, path), content);

describe("localDataFolders", () => {
  it("returns nothing without a volumes folder", () => {
    expect(localDataFolders(root)).toEqual([]);
  });

  it("returns nothing for an empty volumes folder", () => {
    makeFolder("volumes");
    expect(localDataFolders(root)).toEqual([]);
  });

  it("returns only the known folders that exist and leaves out any other folder", () => {
    makeFolder("volumes/uploads");
    makeFolder("volumes/postgres");
    makeFolder("volumes/meili");
    expect(localDataFolders(root)).toEqual([
      "volumes/postgres",
      "volumes/uploads",
    ]);
  });

  it("returns all four folders in a fixed order", () => {
    makeFolder("volumes/uploads");
    makeFolder("volumes/minio");
    makeFolder("volumes/redis");
    makeFolder("volumes/postgres");
    expect(localDataFolders(root)).toEqual([
      "volumes/postgres",
      "volumes/redis",
      "volumes/minio",
      "volumes/uploads",
    ]);
  });

  it("refuses volumes that is a link to a folder", () => {
    mkdirSync(join(outside, "postgres"));
    symlinkSync(outside, join(root, "volumes"));
    expect(thrownMessage(() => localDataFolders(root))).toBe(refusedVolumes);
  });

  it("refuses volumes that is a dangling link", () => {
    symlinkSync(join(outside, "missing"), join(root, "volumes"));
    expect(thrownMessage(() => localDataFolders(root))).toBe(refusedVolumes);
  });

  it("refuses volumes that is a file", () => {
    makeFile("volumes");
    expect(thrownMessage(() => localDataFolders(root))).toBe(refusedVolumes);
  });

  describe.each(refusedFolders)("volumes/%s", (name, message) => {
    beforeEach(() => {
      makeFolder("volumes");
    });

    it("is refused when it is a link to a folder outside", () => {
      symlinkSync(outside, join(root, "volumes", name));
      expect(thrownMessage(() => localDataFolders(root))).toBe(message);
    });

    it("is refused when it is a dangling link", () => {
      symlinkSync(join(outside, "missing"), join(root, "volumes", name));
      expect(thrownMessage(() => localDataFolders(root))).toBe(message);
    });

    it("is refused when it is a file", () => {
      makeFile(join("volumes", name));
      expect(thrownMessage(() => localDataFolders(root))).toBe(message);
    });
  });
});

describe("emptyFolders", () => {
  beforeEach(() => {
    makeFolder("volumes/postgres");
  });

  it("removes nested files, folders and dotfiles and keeps the folder and its neighbour", async () => {
    makeFolder("volumes/postgres/base/16384");
    makeFolder("volumes/postgres/.hidden");
    makeFile("volumes/postgres/PG_VERSION", "16");
    makeFile("volumes/postgres/base/16384/1259");
    makeFile("volumes/postgres/.hidden/file");
    makeFile("volumes/postgres/.dotfile");
    makeFolder("volumes/redis");
    makeFile("volumes/redis/dump.rdb", "redis data");

    await expect(emptyFolders(root, ["volumes/postgres"])).resolves.toBe(
      "emptied",
    );

    expect(readdirSync(join(root, "volumes/postgres"))).toEqual([]);
    expect(readFileSync(join(root, "volumes/redis/dump.rdb"), "utf8")).toBe(
      "redis data",
    );
  });

  it("empties every folder it is given", async () => {
    makeFolder("volumes/uploads");
    makeFile("volumes/postgres/PG_VERSION");
    makeFile("volumes/uploads/logo.png");

    await expect(
      emptyFolders(root, ["volumes/postgres", "volumes/uploads"]),
    ).resolves.toBe("emptied");

    expect(readdirSync(join(root, "volumes/postgres"))).toEqual([]);
    expect(readdirSync(join(root, "volumes/uploads"))).toEqual([]);
  });

  it("keeps the mode of the folder", async () => {
    chmodSync(join(root, "volumes/postgres"), 0o700);
    makeFile("volumes/postgres/PG_VERSION");

    await emptyFolders(root, ["volumes/postgres"]);

    expect(statSync(join(root, "volumes/postgres")).mode & 0o777).toBe(0o700);
    expect(readdirSync(join(root, "volumes/postgres"))).toEqual([]);
  });

  it("removes links inside the folder and keeps what they point to", async () => {
    makeFolder("volumes/postgres/nested");
    symlinkSync(outside, join(root, "volumes/postgres/folder-link"));
    symlinkSync(outside, join(root, "volumes/postgres/nested/folder-link"));
    symlinkSync(
      join(outside, "keep.txt"),
      join(root, "volumes/postgres/file-link"),
    );
    expect(
      lstatSync(join(root, "volumes/postgres/folder-link")).isSymbolicLink(),
    ).toBe(true);

    await expect(emptyFolders(root, ["volumes/postgres"])).resolves.toBe(
      "emptied",
    );

    expect(readdirSync(join(root, "volumes/postgres"))).toEqual([]);
    expect(readdirSync(outside)).toEqual(["keep.txt"]);
    expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe(
      "outside data",
    );
  });

  it.each(["EACCES", "EPERM"])(
    "reports denied when reading the folder fails with %s",
    async (code) => {
      makeFile("volumes/postgres/PG_VERSION");
      vi.mocked(readdir).mockRejectedValue(failure(code));
      await expect(emptyFolders(root, ["volumes/postgres"])).resolves.toBe(
        "denied",
      );
    },
  );

  it.each(["EACCES", "EPERM"])(
    "reports denied when removing an entry fails with %s",
    async (code) => {
      makeFile("volumes/postgres/PG_VERSION");
      vi.mocked(rm).mockRejectedValue(failure(code));
      await expect(emptyFolders(root, ["volumes/postgres"])).resolves.toBe(
        "denied",
      );
      expect(existsSync(join(root, "volumes/postgres/PG_VERSION"))).toBe(true);
    },
  );

  it("reports emptied when an entry disappears before it is removed", async () => {
    vi.mocked(readdir).mockResolvedValueOnce(["gone"] as never);
    await expect(emptyFolders(root, ["volumes/postgres"])).resolves.toBe(
      "emptied",
    );
  });

  it("rejects with the original error when reading fails for another reason", async () => {
    const error = failure("EIO");
    vi.mocked(readdir).mockRejectedValue(error);
    await expect(emptyFolders(root, ["volumes/postgres"])).rejects.toBe(error);
  });

  it("rejects with the original error when removing fails for another reason", async () => {
    makeFile("volumes/postgres/PG_VERSION");
    const error = failure("EIO");
    vi.mocked(rm).mockRejectedValue(error);
    await expect(emptyFolders(root, ["volumes/postgres"])).rejects.toBe(error);
  });
});
