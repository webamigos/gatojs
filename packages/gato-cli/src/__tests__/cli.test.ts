import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  cliDependency,
  commandPrefix,
  createKitDir,
  kitSourceFromEnv,
  runMetaCommand,
  usage,
} from "../cli.js";

const npm = { distribution: "npm", version: "1.2.3" } as const;
const bundle = { distribution: "bundle", version: "1.2.3" } as const;

function linesOf(text: string): string[] {
  return text.split("\n");
}

describe("usage", () => {
  it("first line of the npm distribution names the gato command", () => {
    expect(linesOf(usage("npm"))[0]).toBe("Usage: gato <command> [options]");
  });

  it("first line of the bundle distribution names npm run gato --", () => {
    expect(linesOf(usage("bundle"))[0]).toBe(
      "Usage: npm run gato -- <command> [options]",
    );
  });

  it.each([
    "  gato create <dir>",
    "  gato add <module>",
    "  gato remove <module>",
    "  gato list",
    "  gato generate",
    "  gato state sync",
    "  gato skills link",
    "  gato help",
    "  gato version",
    "  gato doctor --files | --jobs",
    "  gato eject <file> --reason",
    "  gato eject --undo <file>",
  ])("npm usage lists a line starting with %s", (prefix) => {
    expect(linesOf(usage("npm")).some((line) => line.startsWith(prefix))).toBe(
      true,
    );
  });

  it.each([
    "  npm run gato -- create <dir>",
    "  npm run gato -- add <module>",
    "  npm run gato -- remove <module>",
    "  npm run gato -- list",
    "  npm run gato -- generate",
    "  npm run gato -- state sync",
    "  npm run gato -- skills link",
    "  npm run gato -- help",
    "  npm run gato -- version",
    "  npm run gato -- doctor --files | --jobs",
    "  npm run gato -- eject <file> --reason",
    "  npm run gato -- eject --undo <file>",
  ])("bundle usage lists a line starting with %s", (prefix) => {
    expect(
      linesOf(usage("bundle")).some((line) => line.startsWith(prefix)),
    ).toBe(true);
  });

  it("npm usage has no command line with the npm run prefix", () => {
    expect(
      linesOf(usage("npm")).filter((line) => line.startsWith("  npm run")),
    ).toEqual([]);
  });

  it("bundle usage has no bare gato command line", () => {
    expect(
      linesOf(usage("bundle")).filter((line) => line.startsWith("  gato ")),
    ).toEqual([]);
  });

  it.each(["npm", "bundle"] as const)(
    "%s usage lists state sync and no kit sync",
    (distribution) => {
      const lines = linesOf(usage(distribution));
      expect(lines.filter((line) => line.endsWith("state sync"))).toHaveLength(
        1,
      );
      expect(lines.filter((line) => line.includes("kit sync"))).toEqual([]);
    },
  );

  it.each(["npm", "bundle"] as const)(
    "%s usage documents --source and GATO_SOURCE only",
    (distribution) => {
      const text = usage(distribution);
      expect(text).toContain("[--source <path|url>]");
      expect(text).toContain("GATO_SOURCE");
      expect(text).not.toContain("--kit");
      expect(text).not.toContain("KIT_SOURCE");
      expect(text).not.toContain("WA_");
      expect(text).not.toContain("kitRepo");
      expect(text).not.toContain(".wa/");
    },
  );

  it.each([
    ["npm", "gato"],
    ["bundle", "npm run gato --"],
  ] as const)(
    "%s usage has the exact update and source order lines",
    (distribution, prefix) => {
      const lines = linesOf(usage(distribution));
      expect(lines).toContain(
        `  ${prefix} update <version> [--source <path|url>] [--dry-run] [--no-install]`,
      );
      expect(lines).toContain(
        "then the gatoRepo from .gato/state.json at tag v<gatoVersion>.",
      );
    },
  );

  it("create usage documents --source <path>", () => {
    expect(usage("npm")).toContain(
      "[--no-git] [--source <path>] [--cli-source <tarball>]",
    );
  });

  it.each([
    ["npm", "  gato skills link"],
    ["bundle", "  npm run gato -- skills link"],
  ] as const)("%s usage has the exact line %j", (distribution, line) => {
    expect(linesOf(usage(distribution))).toContain(line);
  });
});

describe("runMetaCommand", () => {
  it("empty argv prints usage to stderr and exits 1", () => {
    const outcome = runMetaCommand([], npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(outcome?.stderr).toBe(usage("npm"));
    expect(outcome?.stderr?.startsWith("Usage: gato <command> [options]")).toBe(
      true,
    );
  });

  it("empty argv for the bundle prints the npm run usage", () => {
    const outcome = runMetaCommand([], bundle);
    expect(outcome?.exitCode).toBe(1);
    expect(
      outcome?.stderr?.startsWith("Usage: npm run gato -- <command> [options]"),
    ).toBe(true);
  });

  it.each([["help"], ["--help"], ["-h"]])(
    "%s prints npm usage to stdout and exits 0",
    (arg) => {
      const outcome = runMetaCommand([arg], npm);
      expect(outcome?.exitCode).toBe(0);
      expect(outcome?.stderr).toBeNull();
      expect(outcome?.stdout).toBe(usage("npm"));
      expect(
        outcome?.stdout?.startsWith("Usage: gato <command> [options]"),
      ).toBe(true);
    },
  );

  it.each([["help"], ["--help"], ["-h"]])(
    "%s for the bundle prints bundle usage to stdout",
    (arg) => {
      const outcome = runMetaCommand([arg], bundle);
      expect(outcome?.stdout).toBe(usage("bundle"));
      expect(
        outcome?.stdout?.startsWith(
          "Usage: npm run gato -- <command> [options]",
        ),
      ).toBe(true);
    },
  );

  it.each([["version"], ["--version"], ["-v"]])(
    "%s prints the identity version and exits 0",
    (arg) => {
      expect(runMetaCommand([arg], npm)).toEqual({
        exitCode: 0,
        stdout: "1.2.3",
        stderr: null,
      });
    },
  );

  it.each([["version"], ["--version"], ["-v"]])(
    "%s prints another identity version verbatim",
    (arg) => {
      expect(
        runMetaCommand([arg], { distribution: "bundle", version: "0.1.0" }),
      ).toEqual({ exitCode: 0, stdout: "0.1.0", stderr: null });
    },
  );

  it.each([
    [["create", "app"]],
    [["add", "m"]],
    [["remove", "m"]],
    [["list"]],
    [["update", "1.0.0"]],
    [["generate"]],
    [["state", "sync"]],
    [["skills", "link"]],
    [["doctor", "--files"]],
    [["doctor"]],
    [["eject", "src/a.ts", "--reason", "x"]],
    [["eject", "--undo", "src/a.ts"]],
  ])("known command %j is left to the caller", (argv) => {
    expect(runMetaCommand(argv, npm)).toBeNull();
    expect(runMetaCommand(argv, bundle)).toBeNull();
  });

  it("unknown command prints error and usage to stderr and exits 1", () => {
    const outcome = runMetaCommand(["nope"], npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(outcome?.stderr).toBe("Unknown command: nope\n\n" + usage("npm"));
    expect(
      outcome?.stderr?.startsWith(
        "Unknown command: nope\n\nUsage: gato <command> [options]",
      ),
    ).toBe(true);
  });

  it("unknown command for the bundle appends bundle usage", () => {
    const outcome = runMetaCommand(["nope"], bundle);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(
      outcome?.stderr?.startsWith(
        "Unknown command: nope\n\nUsage: npm run gato -- <command> [options]",
      ),
    ).toBe(true);
  });

  it.each([
    [["kit", "sync"], "kit sync"],
    [["kit"], "kit"],
    [["kit", "nope"], "kit"],
    [["kit", "link", "extra"], "kit"],
  ])("kit command %j is rejected as unknown", (argv) => {
    const outcome = runMetaCommand(argv, npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(outcome?.stderr?.startsWith("Unknown command: kit\n\n")).toBe(true);
  });

  it("kit sync is unknown for the bundle too", () => {
    expect(
      runMetaCommand(["kit", "sync"], bundle)?.stderr?.startsWith(
        "Unknown command: kit\n\n",
      ),
    ).toBe(true);
  });

  it("skills without a subcommand is unknown", () => {
    const outcome = runMetaCommand(["skills"], npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(outcome?.stderr?.startsWith("Unknown command: skills\n\n")).toBe(
      true,
    );
  });

  it("skills with an unknown subcommand is unknown", () => {
    const outcome = runMetaCommand(["skills", "nope"], npm);
    expect(outcome).toEqual({
      exitCode: 1,
      stdout: null,
      stderr: "Unknown command: skills nope\n\n" + usage("npm"),
    });
  });

  it("unknown skills subcommand message names skills and the subcommand, not extra arguments", () => {
    const outcome = runMetaCommand(["skills", "nope", "extra"], bundle);
    expect(outcome?.exitCode).toBe(1);
    expect(
      outcome?.stderr?.startsWith("Unknown command: skills nope\n\n"),
    ).toBe(true);
  });

  it("sync is not a skills subcommand and link is not a state subcommand", () => {
    expect(runMetaCommand(["skills", "sync"], npm)?.exitCode).toBe(1);
    expect(runMetaCommand(["state", "link"], npm)?.exitCode).toBe(1);
  });

  it("unknown command message names only the command word, not extra arguments", () => {
    const outcome = runMetaCommand(["nope", "extra"], npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(outcome?.stderr?.startsWith("Unknown command: nope\n\n")).toBe(true);
  });

  it("state without a subcommand is unknown", () => {
    expect(runMetaCommand(["state"], npm)).toEqual({
      exitCode: 1,
      stdout: null,
      stderr: "Unknown command: state\n\n" + usage("npm"),
    });
  });

  it("state with another subcommand is unknown and names both words", () => {
    expect(runMetaCommand(["state", "link", "extra"], npm)).toEqual({
      exitCode: 1,
      stdout: null,
      stderr: "Unknown command: state link\n\n" + usage("npm"),
    });
  });

  it("an unknown first word wins over help later in argv", () => {
    const outcome = runMetaCommand(["nope", "--help"], npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stderr?.startsWith("Unknown command: nope")).toBe(true);
  });

  it("help as the first argument wins over a following unknown word", () => {
    expect(runMetaCommand(["--help", "nope"], npm)).toEqual({
      exitCode: 0,
      stdout: usage("npm"),
      stderr: null,
    });
  });
});

describe("kitSourceFromEnv", () => {
  it("GATO_SOURCE is used", () => {
    expect(kitSourceFromEnv({ GATO_SOURCE: "/a" })).toBe("/a");
  });

  it.each([
    [{ GATO_KIT_SOURCE: "/a" }],
    [{ WA_KIT_SOURCE: "/b" }],
    [{ GATO_KIT_SOURCE: "/a", WA_KIT_SOURCE: "/b" }],
    [{ GATO_KIT_SOURCE: "/a", GATO_SOURCE: "" }],
    [{ WA_KIT_SOURCE: "/b", GATO_SOURCE: "" }],
    [{ KIT_SOURCE: "/x" }],
  ])("%j gives undefined because only GATO_SOURCE is read", (env) => {
    expect(kitSourceFromEnv(env)).toBeUndefined();
  });

  it("GATO_SOURCE wins over the old variables", () => {
    expect(
      kitSourceFromEnv({
        GATO_SOURCE: "/new",
        GATO_KIT_SOURCE: "/a",
        WA_KIT_SOURCE: "/b",
      }),
    ).toBe("/new");
  });

  it("no variables give undefined", () => {
    expect(kitSourceFromEnv({})).toBeUndefined();
  });

  it("an empty GATO_SOURCE gives undefined, not an empty string", () => {
    expect(kitSourceFromEnv({ GATO_SOURCE: "" })).toBeUndefined();
  });

  test.prop([
    fc.string({ minLength: 1 }),
    fc.option(fc.string(), { nil: undefined }),
    fc.option(fc.string(), { nil: undefined }),
  ])(
    "a non-empty GATO_SOURCE is always returned verbatim",
    (source, oldGato, oldWa) => {
      expect(
        kitSourceFromEnv({
          GATO_SOURCE: source,
          GATO_KIT_SOURCE: oldGato,
          WA_KIT_SOURCE: oldWa,
        }),
      ).toBe(source);
    },
  );

  test.prop([
    fc.constantFrom<string | undefined>("", undefined),
    fc.string({ minLength: 1 }),
    fc.string({ minLength: 1 }),
  ])(
    "without GATO_SOURCE the old variables never yield a value",
    (source, oldGato, oldWa) => {
      expect(
        kitSourceFromEnv({
          GATO_SOURCE: source,
          GATO_KIT_SOURCE: oldGato,
          WA_KIT_SOURCE: oldWa,
        }),
      ).toBeUndefined();
    },
  );
});

describe("createKitDir", () => {
  it("absolute --source is used for the npm distribution", () => {
    expect(
      createKitDir({
        kitFlag: "/tmp/src",
        distribution: "npm",
        bundleDir: "/x/.gato/bin",
      }),
    ).toBe("/tmp/src");
  });

  it("absolute --source wins over the bundle location", () => {
    expect(
      createKitDir({
        kitFlag: "/tmp/src",
        distribution: "bundle",
        bundleDir: "/x/.gato/bin",
      }),
    ).toBe("/tmp/src");
  });

  it.each(["npm", "bundle"] as const)(
    "relative --source is resolved against the working directory for %s",
    (distribution) => {
      expect(
        createKitDir({
          kitFlag: "some/src",
          distribution,
          bundleDir: "/x/.gato/bin",
        }),
      ).toBe(join(process.cwd(), "some/src"));
    },
  );

  it("without --source the bundle uses the checkout two levels above it", () => {
    expect(
      createKitDir({
        kitFlag: null,
        distribution: "bundle",
        bundleDir: "/repo/.gato/bin",
      }),
    ).toBe("/repo");
  });

  it.each(["/repo/.gato/bin", "/usr/lib/node_modules/gato-cli/dist"])(
    "without --source the npm distribution refuses to guess from bundle dir %s",
    (bundleDir) => {
      expect(() =>
        createKitDir({ kitFlag: null, distribution: "npm", bundleDir }),
      ).toThrow(/^gato create needs --source <path to a GatoJS checkout>$/);
    },
  );
});

describe("cliDependency", () => {
  it("npm without a source depends on the caret of its own version", () => {
    expect(
      cliDependency({
        distribution: "npm",
        version: "0.2.0",
        cliSource: null,
        cwd: "/w",
      }),
    ).toBe("^0.2.0");
  });

  it("npm uses its own version, not a fixed one", () => {
    expect(
      cliDependency({
        distribution: "npm",
        version: "1.10.3",
        cliSource: null,
        cwd: "/w",
      }),
    ).toBe("^1.10.3");
  });

  it("a relative source is resolved against cwd and prefixed with file:", () => {
    expect(
      cliDependency({
        distribution: "npm",
        version: "0.2.0",
        cliSource: "pack/gato-cli-0.2.0.tgz",
        cwd: "/w",
      }),
    ).toBe("file:/w/pack/gato-cli-0.2.0.tgz");
  });

  it("a relative source with .. is normalised against cwd", () => {
    expect(
      cliDependency({
        distribution: "npm",
        version: "0.2.0",
        cliSource: "../pack/x.tgz",
        cwd: "/w/app",
      }),
    ).toBe("file:/w/pack/x.tgz");
  });

  it("an absolute source is kept and prefixed with file:", () => {
    expect(
      cliDependency({
        distribution: "npm",
        version: "0.2.0",
        cliSource: "/abs/x.tgz",
        cwd: "/w",
      }),
    ).toBe("file:/abs/x.tgz");
  });

  it("bundle without a source adds no dependency", () => {
    expect(
      cliDependency({
        distribution: "bundle",
        version: "0.2.0",
        cliSource: null,
        cwd: "/w",
      }),
    ).toBeNull();
  });

  it("bundle with a source depends on the resolved file", () => {
    expect(
      cliDependency({
        distribution: "bundle",
        version: "0.2.0",
        cliSource: "x.tgz",
        cwd: "/w",
      }),
    ).toBe("file:/w/x.tgz");
  });

  it("bundle with an absolute source depends on that file", () => {
    expect(
      cliDependency({
        distribution: "bundle",
        version: "0.2.0",
        cliSource: "/t/gato-cli-0.2.0.tgz",
        cwd: "/w",
      }),
    ).toBe("file:/t/gato-cli-0.2.0.tgz");
  });

  const segment = fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,7}$/);

  test.prop([
    fc.constantFrom("npm" as const, "bundle" as const),
    fc.array(segment, { minLength: 1, maxLength: 4 }),
  ])(
    "any absolute normalised source becomes file:<source>",
    (distribution, parts) => {
      const source = `/${parts.join("/")}.tgz`;
      expect(
        cliDependency({
          distribution,
          version: "0.2.0",
          cliSource: source,
          cwd: "/w",
        }),
      ).toBe(`file:${source}`);
    },
  );
});

describe("commandPrefix", () => {
  it("the npm distribution runs its commands as gato", () => {
    expect(commandPrefix("npm")).toBe("gato");
  });

  it("the bundle distribution runs its commands through npm run gato --", () => {
    expect(commandPrefix("bundle")).toBe("npm run gato --");
  });
});
