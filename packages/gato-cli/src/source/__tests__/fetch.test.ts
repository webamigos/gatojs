import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  makeKitRepo,
  makeTempDir,
  removeTempDirs,
} from "../../__tests__/helpers.js";
import type { KitState } from "../../manifest/schema.js";
import { spawnRunner } from "../../process/runner.js";
import type { Runner } from "../../process/runner.js";
import {
  cloneKitVersion,
  kitSourceLocation,
  resolveKitSource,
} from "../source.js";

// WHY: every test builds git repos through several subprocesses (about 1 s idle); on a loaded runner that
// passes the default 5 s, so this file raises its own limit instead of the global one.
vi.setConfig({ testTimeout: 30_000 });

const git = promisify(execFile);

const baseState: KitState = {
  kitVersion: "0.1.0",
  kitRepo: "https://github.com/webamigos/wa-kit.git",
  kitFormat: 13,
  project: { name: "WA App", slug: "wa-app" },
  locales: ["pl", "en"],
  modules: {},
  projectModules: {},
  ejected: {},
};

let tmpDir: string;
let runner: ReturnType<typeof vi.fn<Runner>>;

beforeEach(async () => {
  tmpDir = await makeTempDir();
  runner = vi.fn<Runner>(async () => {});
});

afterEach(async () => {
  await removeTempDirs();
});

describe("resolveKitSource", () => {
  it("lokalna ścieżka z zgodną wersją jest zwracana bez klonowania", async () => {
    const kitDir = await makeKitRepo("kit");
    const source = await resolveKitSource({
      kitFlag: kitDir,
      envSource: undefined,
      state: baseState,
      runner,
      tmpDir,
    });
    expect(source).toBe(kitDir);
    expect(runner).not.toHaveBeenCalled();
  });

  it("lokalny kit w wersji 0.1.0 przy projekcie 9.9.9 kończy się błędem z obiema wersjami", async () => {
    const kitDir = await makeKitRepo("kit");
    await expect(
      resolveKitSource({
        kitFlag: kitDir,
        envSource: undefined,
        state: { ...baseState, kitVersion: "9.9.9" },
        runner,
        tmpDir,
      }),
    ).rejects.toThrow(
      `GatoJS checkout in ${kitDir} has version 0.1.0, the project uses 9.9.9`,
    );
  });

  it("niezgodna wersja lokalnego kitu z GATO_SOURCE też kończy się błędem", async () => {
    const kitDir = await makeKitRepo("kit");
    await expect(
      resolveKitSource({
        kitFlag: null,
        envSource: kitDir,
        state: { ...baseState, kitVersion: "9.9.9" },
        runner,
        tmpDir,
      }),
    ).rejects.toThrow("has version 0.1.0, the project uses 9.9.9");
  });

  it("niezgodna wersja lokalnego kitu z state.kitRepo też kończy się błędem", async () => {
    const kitDir = await makeKitRepo("kit");
    await expect(
      resolveKitSource({
        kitFlag: null,
        envSource: undefined,
        state: { ...baseState, kitVersion: "9.9.9", kitRepo: kitDir },
        runner,
        tmpDir,
      }),
    ).rejects.toThrow("has version 0.1.0, the project uses 9.9.9");
  });

  it("kitFlag ma pierwszeństwo przed GATO_SOURCE i state.kitRepo", async () => {
    const flagKit = await makeKitRepo("kit");
    const envKit = await makeKitRepo("kit");
    const repoKit = await makeKitRepo("kit");
    const source = await resolveKitSource({
      kitFlag: flagKit,
      envSource: envKit,
      state: { ...baseState, kitRepo: repoKit },
      runner,
      tmpDir,
    });
    expect(source).toBe(flagKit);
  });

  it("GATO_SOURCE ma pierwszeństwo przed state.kitRepo, gdy brak kitFlag", async () => {
    const envKit = await makeKitRepo("kit");
    const repoKit = await makeKitRepo("kit");
    const source = await resolveKitSource({
      kitFlag: null,
      envSource: envKit,
      state: { ...baseState, kitRepo: repoKit },
      runner,
      tmpDir,
    });
    expect(source).toBe(envKit);
  });

  it("state.kitRepo jest użyte, gdy brak kitFlag i GATO_SOURCE", async () => {
    const repoKit = await makeKitRepo("kit");
    const source = await resolveKitSource({
      kitFlag: null,
      envSource: undefined,
      state: { ...baseState, kitRepo: repoKit },
      runner,
      tmpDir,
    });
    expect(source).toBe(repoKit);
  });

  it("URL z :// jest klonowany płytko na tag wersji projektu do tmpDir/wa-kit", async () => {
    const source = await resolveKitSource({
      kitFlag: "https://example.com/org/wa-kit.git",
      envSource: undefined,
      state: baseState,
      runner,
      tmpDir,
    });
    expect(source).toBe(join(tmpDir, "gato"));
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner).toHaveBeenCalledWith(
      "git",
      [
        "-c",
        "advice.detachedHead=false",
        "clone",
        "--depth",
        "1",
        "--branch",
        "v0.1.0",
        "--quiet",
        "--",
        "https://example.com/org/wa-kit.git",
        join(tmpDir, "gato"),
      ],
      expect.any(String),
    );
  });

  it("adres git@ jest traktowany jak URL, a nie jak ścieżka lokalna", async () => {
    const source = await resolveKitSource({
      kitFlag: "git@github.com:webamigos/wa-kit.git",
      envSource: undefined,
      state: baseState,
      runner,
      tmpDir,
    });
    expect(source).toBe(join(tmpDir, "gato"));
    expect(runner).toHaveBeenCalledWith(
      "git",
      [
        "-c",
        "advice.detachedHead=false",
        "clone",
        "--depth",
        "1",
        "--branch",
        "v0.1.0",
        "--quiet",
        "--",
        "git@github.com:webamigos/wa-kit.git",
        join(tmpDir, "gato"),
      ],
      expect.any(String),
    );
  });

  it.each([
    ["kitFlag", "--upload-pack=touch /tmp/x://"],
    ["envSource", "--upload-pack=touch /tmp/x://"],
    ["state.kitRepo", "--upload-pack=touch /tmp/x://"],
    ["kitFlag", "-lokalny-katalog"],
    ["envSource", "-lokalny-katalog"],
    ["state.kitRepo", "-lokalny-katalog"],
  ])(
    "źródło z %s zaczynające się od myślnika (%s) jest odrzucone przed uruchomieniem runnera",
    async (origin, value) => {
      await expect(
        resolveKitSource({
          kitFlag: origin === "kitFlag" ? value : null,
          envSource: origin === "envSource" ? value : undefined,
          state:
            origin === "state.kitRepo"
              ? { ...baseState, kitRepo: value }
              : baseState,
          runner,
          tmpDir,
        }),
      ).rejects.toThrow(`Invalid GatoJS source: ${value}`);
      expect(runner).not.toHaveBeenCalled();
    },
  );

  it.each(
    [
      "ext::sh -c touch% /tmp/x",
      "ext::sh -c x ://",
      "fd::3",
      "git://host/repo.git",
      "http://host/repo.git",
    ].flatMap((value) =>
      ["kitFlag", "envSource", "state.kitRepo"].map(
        (origin) => [origin, value] as const,
      ),
    ),
  )(
    "źródło z %s o nieznanym transporcie (%s) jest odrzucone przed uruchomieniem runnera",
    async (origin, value) => {
      await expect(
        resolveKitSource({
          kitFlag: origin === "kitFlag" ? value : null,
          envSource: origin === "envSource" ? value : undefined,
          state:
            origin === "state.kitRepo"
              ? { ...baseState, kitRepo: value }
              : baseState,
          runner,
          tmpDir,
        }),
      ).rejects.toThrow(`Invalid GatoJS source: ${value}`);
      expect(runner).not.toHaveBeenCalled();
    },
  );

  it.each([
    "https://github.com/webamigos/wa-kit.git",
    "ssh://git@github.com/webamigos/wa-kit.git",
    "file:///tmp/wa-kit.git",
    "git@github.com:webamigos/wa-kit.git",
  ])(
    "źródło %s ze znanym transportem jest klonowane jako zdalne",
    async (url) => {
      const source = await resolveKitSource({
        kitFlag: url,
        envSource: undefined,
        state: baseState,
        runner,
        tmpDir,
      });
      expect(source).toBe(join(tmpDir, "gato"));
      expect(runner).toHaveBeenCalledTimes(1);
      expect(runner).toHaveBeenCalledWith(
        "git",
        [
          "-c",
          "advice.detachedHead=false",
          "clone",
          "--depth",
          "1",
          "--branch",
          "v0.1.0",
          "--quiet",
          "--",
          url,
          join(tmpDir, "gato"),
        ],
        expect.any(String),
      );
    },
  );

  it("tag w klonie wynika z wersji projektu", async () => {
    await resolveKitSource({
      kitFlag: "git@github.com:webamigos/wa-kit.git",
      envSource: undefined,
      state: { ...baseState, kitVersion: "2.4.6" },
      runner,
      tmpDir,
    });
    expect(runner.mock.calls[0]?.[1]).toContain("v2.4.6");
  });

  it("domyślne state.kitRepo w postaci URL jest klonowane", async () => {
    await resolveKitSource({
      kitFlag: null,
      envSource: undefined,
      state: baseState,
      runner,
      tmpDir,
    });
    expect(runner.mock.calls[0]?.[1]).toContain(
      "https://github.com/webamigos/wa-kit.git",
    );
  });

  it("błąd klonowania dostaje komunikat z wersją, adresem i podpowiedzią", async () => {
    runner.mockRejectedValueOnce(new Error("fatal"));
    await expect(
      resolveKitSource({
        kitFlag: "https://example.com/org/wa-kit.git",
        envSource: undefined,
        state: baseState,
        runner,
        tmpDir,
      }),
    ).rejects.toThrow(
      "Could not fetch GatoJS v0.1.0 from https://example.com/org/wa-kit.git. Check access (gh auth status) or pass --source <path>",
    );
  });

  it("błąd klonowania zachowuje błąd runnera jako cause", async () => {
    const failure = new Error("fatal: repository not found");
    runner.mockRejectedValueOnce(failure);
    const error: unknown = await resolveKitSource({
      kitFlag: "https://example.com/org/wa-kit.git",
      envSource: undefined,
      state: baseState,
      runner,
      tmpDir,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(
      "Could not fetch GatoJS v0.1.0 from https://example.com/org/wa-kit.git.",
    );
    expect((error as Error).cause).toBe(failure);
  });

  it("nieistniejące repo przez prawdziwy git kończy się podpowiedzią gh auth status i --source", async () => {
    await expect(
      resolveKitSource({
        kitFlag: "file:///nie/istnieje.git",
        envSource: undefined,
        state: baseState,
        runner: spawnRunner,
        tmpDir,
      }),
    ).rejects.toThrow(
      "Could not fetch GatoJS v0.1.0 from file:///nie/istnieje.git. Check access (gh auth status) or pass --source <path>",
    );
  });
});

async function setKitVersion(dir: string, version: string): Promise<void> {
  const path = join(dir, "gato/gato.json");
  const config = JSON.parse(await readFile(path, "utf8")) as Record<
    string,
    unknown
  >;
  await writeFile(path, JSON.stringify({ ...config, version }, null, 2));
}

async function commitAndTag(dir: string, tag: string): Promise<void> {
  await git("git", ["-C", dir, "add", "-A"]);
  await git("git", ["-C", dir, "commit", "-q", "-m", tag]);
  await git("git", ["-C", dir, "tag", "-a", tag, "-m", tag]);
}

async function makeTaggedRepo(): Promise<string> {
  const dir = await makeKitRepo("kit");
  await writeFile(join(dir, "marker.txt"), "z tagu v0.1.0");
  await commitAndTag(dir, "v0.1.0");
  await setKitVersion(dir, "0.2.0");
  await writeFile(join(dir, "marker.txt"), "z tagu v0.2.0");
  await commitAndTag(dir, "v0.2.0");
  await writeFile(join(dir, "marker.txt"), "zmiana w drzewie roboczym");
  await setKitVersion(dir, "0.9.0");
  return dir;
}

describe("cloneKitVersion", () => {
  it("klon lokalnego repozytorium na v0.1.0 ma kit.json 0.1.0 i treść z tagu, a nie z drzewa roboczego", async () => {
    const repo = await makeTaggedRepo();
    const cloned = await cloneKitVersion({
      source: repo,
      version: "0.1.0",
      runner: spawnRunner,
      tmpDir,
      name: "stary",
    });
    expect(cloned).toBe(join(tmpDir, "stary"));
    const config = JSON.parse(
      await readFile(join(cloned, "gato/gato.json"), "utf8"),
    ) as { version: string };
    expect(config.version).toBe("0.1.0");
    expect(await readFile(join(cloned, "marker.txt"), "utf8")).toBe(
      "z tagu v0.1.0",
    );
  });

  it("klon na v0.2.0 bierze treść tagu v0.2.0", async () => {
    const repo = await makeTaggedRepo();
    const cloned = await cloneKitVersion({
      source: repo,
      version: "0.2.0",
      runner: spawnRunner,
      tmpDir,
      name: "nowy",
    });
    expect(await readFile(join(cloned, "marker.txt"), "utf8")).toBe(
      "z tagu v0.2.0",
    );
  });

  it("nieistniejący tag kończy się komunikatem z wersją, źródłem i podpowiedzią", async () => {
    const repo = await makeTaggedRepo();
    await expect(
      cloneKitVersion({
        source: repo,
        version: "9.9.9",
        runner: spawnRunner,
        tmpDir,
        name: "brak",
      }),
    ).rejects.toThrow(
      `Could not fetch GatoJS v9.9.9 from ${repo}. Check access (gh auth status) or pass --source <path>`,
    );
  });

  it("tag wskazujący kit w innej wersji kończy się błędem z katalogiem i obiema wersjami", async () => {
    const repo = await makeTaggedRepo();
    await git("git", ["-C", repo, "tag", "-a", "v0.3.0", "v0.2.0", "-m", "x"]);
    await expect(
      cloneKitVersion({
        source: repo,
        version: "0.3.0",
        runner: spawnRunner,
        tmpDir,
        name: "zly",
      }),
    ).rejects.toThrow(
      `GatoJS checkout in ${join(tmpDir, "zly")} has version 0.2.0, expected 0.3.0`,
    );
  });

  it("runner dostaje płytki klon tagu wersji z -- przed źródłem i katalogiem tmpDir/name", async () => {
    runner.mockRejectedValueOnce(new Error("stop"));
    await expect(
      cloneKitVersion({
        source: "https://example.com/org/wa-kit.git",
        version: "0.2.0",
        runner,
        tmpDir,
        name: "wa-kit-nowy",
      }),
    ).rejects.toThrow(
      "Could not fetch GatoJS v0.2.0 from https://example.com/org/wa-kit.git.",
    );
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner).toHaveBeenCalledWith(
      "git",
      [
        "-c",
        "advice.detachedHead=false",
        "clone",
        "--depth",
        "1",
        "--branch",
        "v0.2.0",
        "--quiet",
        "--",
        "https://example.com/org/wa-kit.git",
        join(tmpDir, "wa-kit-nowy"),
      ],
      expect.any(String),
    );
  });

  it("błąd klonu wersji zachowuje błąd runnera jako cause", async () => {
    const failure = new Error("fatal: Remote branch v0.2.0 not found");
    runner.mockRejectedValueOnce(failure);
    const error: unknown = await cloneKitVersion({
      source: "/sciezka/do/kitu",
      version: "0.2.0",
      runner,
      tmpDir,
      name: "nowy",
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain(
      "Could not fetch GatoJS v0.2.0 from /sciezka/do/kitu.",
    );
    expect((error as Error).cause).toBe(failure);
  });

  it("źródło file:// jest klonowane płytko", async () => {
    runner.mockRejectedValueOnce(new Error("stop"));
    await expect(
      cloneKitVersion({
        source: "file:///tmp/wa-kit.git",
        version: "0.2.0",
        runner,
        tmpDir,
        name: "plik",
      }),
    ).rejects.toThrow("Could not fetch GatoJS v0.2.0");
    expect(runner.mock.calls[0]?.[1]).toEqual([
      "-c",
      "advice.detachedHead=false",
      "clone",
      "--depth",
      "1",
      "--branch",
      "v0.2.0",
      "--quiet",
      "--",
      "file:///tmp/wa-kit.git",
      join(tmpDir, "plik"),
    ]);
  });

  it("ścieżka lokalna też jest klonowana przez runner, a nie użyta wprost", async () => {
    runner.mockRejectedValueOnce(new Error("stop"));
    await expect(
      cloneKitVersion({
        source: "/sciezka/do/kitu",
        version: "0.1.0",
        runner,
        tmpDir,
        name: "lokalny",
      }),
    ).rejects.toThrow("Could not fetch GatoJS v0.1.0 from /sciezka/do/kitu.");
    expect(runner.mock.calls[0]?.[1]).toEqual([
      "-c",
      "advice.detachedHead=false",
      "clone",
      "--branch",
      "v0.1.0",
      "--quiet",
      "--",
      "/sciezka/do/kitu",
      join(tmpDir, "lokalny"),
    ]);
  });
});

describe("kitSourceLocation", () => {
  it.each(["-x", "ext::sh", "ext::sh -c touch% /tmp/x"])(
    "flaga --source=%s jest odrzucona jako nieprawidłowe źródło",
    (value) => {
      expect(() =>
        kitSourceLocation({
          kitFlag: value,
          envSource: undefined,
          state: baseState,
        }),
      ).toThrow(`Invalid GatoJS source: ${value}`);
    },
  );

  it("GATO_SOURCE zaczynające się od myślnika jest odrzucone", () => {
    expect(() =>
      kitSourceLocation({ kitFlag: null, envSource: "-x", state: baseState }),
    ).toThrow("Invalid GatoJS source: -x");
  });

  it("bez flagi i GATO_SOURCE zwraca state.kitRepo", () => {
    expect(
      kitSourceLocation({
        kitFlag: null,
        envSource: undefined,
        state: baseState,
      }),
    ).toBe("https://github.com/webamigos/wa-kit.git");
  });

  it("flaga ma pierwszeństwo przed GATO_SOURCE", () => {
    expect(
      kitSourceLocation({
        kitFlag: "git@github.com:flaga/wa-kit.git",
        envSource: "https://example.com/env/wa-kit.git",
        state: baseState,
      }),
    ).toBe("git@github.com:flaga/wa-kit.git");
  });

  it("GATO_SOURCE ma pierwszeństwo przed state.kitRepo", () => {
    expect(
      kitSourceLocation({
        kitFlag: null,
        envSource: "https://example.com/env/wa-kit.git",
        state: baseState,
      }),
    ).toBe("https://example.com/env/wa-kit.git");
  });

  it("względna ścieżka lokalna jest zwracana jako bezwzględna", () => {
    expect(
      kitSourceLocation({
        kitFlag: "kit-lokalny",
        envSource: undefined,
        state: baseState,
      }),
    ).toBe(resolve("kit-lokalny"));
  });
});
