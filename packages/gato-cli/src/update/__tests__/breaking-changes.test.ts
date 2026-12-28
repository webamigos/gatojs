import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir, removeTempDirs } from "../../__tests__/helpers.js";
import {
  breakingChangeLines,
  readBreakingChanges,
  releaseNotesLines,
} from "../breaking-changes.js";

const STORAGE = {
  release: "0.148.0",
  module: "storage",
  change: "A changed.",
  action: "Do B.",
};
const STORAGE_LINES = [
  "Breaking changes since 0.147.2:",
  "  0.148.0 storage: A changed.",
  "    To do: Do B.",
];

afterEach(async () => {
  await removeTempDirs();
});

describe("breakingChangeLines", () => {
  it("names the release, the module, the change and what to do", () => {
    expect(
      breakingChangeLines({
        entries: [STORAGE],
        from: "0.147.2",
        to: "0.149.0",
        installed: ["core", "storage"],
      }),
    ).toEqual(STORAGE_LINES);
  });

  it("shows an entry of the target release itself", () => {
    expect(
      breakingChangeLines({
        entries: [STORAGE],
        from: "0.147.2",
        to: "0.148.0",
        installed: ["core", "storage"],
      }),
    ).toEqual(STORAGE_LINES);
  });

  it("leaves out an entry of the installed release", () => {
    expect(
      breakingChangeLines({
        entries: [STORAGE],
        from: "0.148.0",
        to: "0.149.0",
        installed: ["core", "storage"],
      }),
    ).toEqual([]);
  });

  it("leaves out an entry of a release after the target", () => {
    expect(
      breakingChangeLines({
        entries: [STORAGE],
        from: "0.147.2",
        to: "0.147.3",
        installed: ["core", "storage"],
      }),
    ).toEqual([]);
  });

  it("leaves out an entry of a module that was not installed", () => {
    expect(
      breakingChangeLines({
        entries: [STORAGE],
        from: "0.147.2",
        to: "0.149.0",
        installed: ["core"],
      }),
    ).toEqual([]);
  });

  it("gives no lines for an empty list", () => {
    expect(
      breakingChangeLines({
        entries: [],
        from: "0.147.2",
        to: "0.149.0",
        installed: ["core", "storage"],
      }),
    ).toEqual([]);
  });

  it("orders releases by number, not as text, and lists the module of each", () => {
    expect(
      breakingChangeLines({
        entries: [
          { release: "0.114.0", module: "core", change: "C.", action: "Do C." },
          { release: "0.99.0", module: "core", change: "D.", action: "Do D." },
          STORAGE,
        ],
        from: "0.98.0",
        to: "0.149.0",
        installed: ["core", "storage"],
      }),
    ).toEqual([
      "Breaking changes since 0.98.0:",
      "  0.99.0 core: D.",
      "    To do: Do D.",
      "  0.114.0 core: C.",
      "    To do: Do C.",
      "  0.148.0 storage: A changed.",
      "    To do: Do B.",
    ]);
  });

  it("compares both ends of the range as numbers", () => {
    const entries = [
      { release: "0.9.0", module: "core", change: "C.", action: "Do C." },
      { release: "0.10.0", module: "core", change: "D.", action: "Do D." },
      { release: "0.100.0", module: "core", change: "E.", action: "Do E." },
    ];

    expect(
      breakingChangeLines({
        entries,
        from: "0.9.0",
        to: "0.20.0",
        installed: ["core"],
      }),
    ).toEqual([
      "Breaking changes since 0.9.0:",
      "  0.10.0 core: D.",
      "    To do: Do D.",
    ]);
  });

  it("shows an entry without a release number as unreleased, after the numbered ones", () => {
    expect(
      breakingChangeLines({
        entries: [
          { ...STORAGE, release: "next" },
          STORAGE,
          { release: "0.114.0", module: "core", change: "C.", action: "Do C." },
        ],
        from: "0.98.0",
        to: "0.149.0",
        installed: ["core", "storage"],
      }),
    ).toEqual([
      "Breaking changes since 0.98.0:",
      "  0.114.0 core: C.",
      "    To do: Do C.",
      "  0.148.0 storage: A changed.",
      "    To do: Do B.",
      "  unreleased storage: A changed.",
      "    To do: Do B.",
    ]);
  });

  it("keeps the order of the file for unreleased entries, after the numbered ones", () => {
    expect(
      breakingChangeLines({
        entries: [
          { release: "next", module: "storage", change: "S.", action: "Do S." },
          { release: "0.148.0", module: "core", change: "N.", action: "Do N." },
          { release: "next", module: "core", change: "Z.", action: "Do Z." },
          { release: "0.114.0", module: "core", change: "M.", action: "Do M." },
          { release: "next", module: "core", change: "A.", action: "Do A." },
        ],
        from: "0.98.0",
        to: "0.149.0",
        installed: ["core", "storage"],
      }),
    ).toEqual([
      "Breaking changes since 0.98.0:",
      "  0.114.0 core: M.",
      "    To do: Do M.",
      "  0.148.0 core: N.",
      "    To do: Do N.",
      "  unreleased storage: S.",
      "    To do: Do S.",
      "  unreleased core: Z.",
      "    To do: Do Z.",
      "  unreleased core: A.",
      "    To do: Do A.",
    ]);
  });

  it("shows an unreleased entry also when it is the only one", () => {
    expect(
      breakingChangeLines({
        entries: [{ ...STORAGE, release: "next" }],
        from: "0.148.0",
        to: "0.149.0",
        installed: ["storage"],
      }),
    ).toEqual([
      "Breaking changes since 0.148.0:",
      "  unreleased storage: A changed.",
      "    To do: Do B.",
    ]);
  });

  it("leaves out an unreleased entry of a module that was not installed", () => {
    expect(
      breakingChangeLines({
        entries: [{ ...STORAGE, release: "next" }],
        from: "0.148.0",
        to: "0.149.0",
        installed: ["core"],
      }),
    ).toEqual([]);
  });

  it("does not reorder the list it was given", () => {
    const entries = [
      STORAGE,
      { release: "0.114.0", module: "core", change: "C.", action: "Do C." },
    ];

    breakingChangeLines({
      entries,
      from: "0.98.0",
      to: "0.149.0",
      installed: ["core", "storage"],
    });

    expect(entries.map(({ release }) => release)).toEqual([
      "0.148.0",
      "0.114.0",
    ]);
  });
});

describe("releaseNotesLines", () => {
  it("gives the releases page of a GitHub repository", () => {
    expect(
      releaseNotesLines("https://github.com/webamigos/gatojs.git"),
    ).toEqual(["Release notes: https://github.com/webamigos/gatojs/releases"]);
  });

  it("removes only the .git ending, not a name that ends with git", () => {
    expect(
      releaseNotesLines("https://github.com/webamigos/my-git.git"),
    ).toEqual(["Release notes: https://github.com/webamigos/my-git/releases"]);
  });

  it("keeps .git in the middle of a repository name", () => {
    expect(releaseNotesLines("https://github.com/a/b.github.git")).toEqual([
      "Release notes: https://github.com/a/b.github/releases",
    ]);
  });

  it("gives the releases page of an http address", () => {
    expect(releaseNotesLines("http://git.example.com/a/b.git")).toEqual([
      "Release notes: http://git.example.com/a/b/releases",
    ]);
  });

  it("writes one slash for an address that ends with a slash", () => {
    expect(releaseNotesLines("https://github.com/webamigos/gatojs/")).toEqual([
      "Release notes: https://github.com/webamigos/gatojs/releases",
    ]);
  });

  it.each([
    "git@example.com:a/b.git",
    "git+https://github.com/a/b.git",
    "/tmp/gatojs",
    "../gatojs.git",
    "",
  ])("gives no line for %j, which is not a web address", (repo) => {
    expect(releaseNotesLines(repo)).toEqual([]);
  });
});

describe("readBreakingChanges", () => {
  async function sourceWith(content: string): Promise<string> {
    const dir = await makeTempDir("gato-breaking-");
    await mkdir(join(dir, "gato"));
    await writeFile(join(dir, "gato/breaking-changes.json"), content);
    return dir;
  }

  it("reads every entry of the file, also an unreleased one", async () => {
    const dir = await sourceWith(`[
  {
    "release": "0.148.0",
    "module": "storage",
    "change": "A changed.",
    "action": "Do B."
  },
  {
    "release": "next",
    "module": "core",
    "change": "C changed.",
    "action": "Do D."
  }
]
`);

    expect(await readBreakingChanges(dir)).toEqual([
      STORAGE,
      {
        release: "next",
        module: "core",
        change: "C changed.",
        action: "Do D.",
      },
    ]);
  });

  it("gives an empty list for a source without the file", async () => {
    const dir = await makeTempDir("gato-breaking-");

    expect(await readBreakingChanges(dir)).toEqual([]);
  });

  it.each([
    [
      "an entry without action",
      '[{ "release": "0.148.0", "module": "storage", "change": "A." }]',
    ],
    [
      "an entry without module",
      '[{ "release": "0.148.0", "change": "A.", "action": "B." }]',
    ],
    [
      "an entry without release",
      '[{ "module": "storage", "change": "A.", "action": "B." }]',
    ],
    [
      "an empty change",
      '[{ "release": "0.148.0", "module": "storage", "change": "", "action": "B." }]',
    ],
    [
      "an empty action",
      '[{ "release": "0.148.0", "module": "storage", "change": "A.", "action": "" }]',
    ],
    [
      "an empty module",
      '[{ "release": "0.148.0", "module": "", "change": "A.", "action": "B." }]',
    ],
    [
      "the release soon",
      '[{ "release": "soon", "module": "storage", "change": "A.", "action": "B." }]',
    ],
    [
      "a release with a v",
      '[{ "release": "v0.148.0", "module": "storage", "change": "A.", "action": "B." }]',
    ],
    [
      "a second entry that is wrong",
      '[{ "release": "0.148.0", "module": "storage", "change": "A.", "action": "B." }, {}]',
    ],
    ["an object instead of a list", '{ "release": "0.148.0" }'],
    ["text that is not JSON", '[{ "release": '],
  ])("refuses %s and names the file", async (_name, content) => {
    const dir = await sourceWith(content);

    await expect(readBreakingChanges(dir)).rejects.toThrow(
      "gato/breaking-changes.json",
    );
  });

  it("does not take a file that it cannot read for a missing one", async () => {
    const dir = await makeTempDir("gato-breaking-");
    await mkdir(join(dir, "gato/breaking-changes.json"), { recursive: true });

    await expect(readBreakingChanges(dir)).rejects.toThrow();
  });
});
