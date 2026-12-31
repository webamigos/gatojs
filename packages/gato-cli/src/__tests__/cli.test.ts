import { join } from "node:path";
import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  GATO_COMMAND,
  cliDependency,
  createKitDir,
  kitSourceFromEnv,
  runMetaCommand,
  runnableCommands,
  usage,
} from "../cli.js";

const npm = { distribution: "npm", version: "1.2.3" } as const;
const bundle = { distribution: "bundle", version: "1.2.3" } as const;

function linesOf(text: string): string[] {
  return text.split("\n");
}

describe("GATO_COMMAND", () => {
  it("is npx gato", () => {
    expect(GATO_COMMAND).toBe("npx gato");
  });
});

describe("usage", () => {
  it("first line names npx gato", () => {
    expect(linesOf(usage())[0]).toBe("Usage: npx gato <command> [options]");
  });

  it.each([
    "  npx gato-cli@latest create <dir>",
    "  npx gato add <module...>",
    "  npx gato remove <module>",
    "  npx gato list",
    "  npx gato generate",
    "  npx gato state sync",
    "  npx gato skills link",
    "  npx gato subfolder",
    "  npx gato help",
    "  npx gato version",
    "  npx gato doctor [--files | --jobs | --agents]",
    "  npx gato eject <file> --reason",
    "  npx gato eject --undo <file>",
  ])("lists a line starting with %s", (prefix) => {
    expect(linesOf(usage()).some((line) => line.startsWith(prefix))).toBe(true);
  });

  it("add takes several modules, remove takes one", () => {
    expect(linesOf(usage())).toContain(
      "  npx gato add <module...> [--source <path|url>] [--no-install]",
    );
    expect(linesOf(usage())).toContain(
      "  npx gato remove <module> [--force] [--no-install]",
    );
  });

  it("only create leaves npx gato: every other command line starts with it", () => {
    const commandLines = linesOf(usage()).filter((line) =>
      line.startsWith("  "),
    );
    expect(commandLines).toHaveLength(24);
    expect(
      commandLines.filter((line) => !line.startsWith("  npx gato ")),
    ).toEqual([
      "  npx gato-cli@latest create <dir> [--modules <a,b>] [--locales <codes>] [--default-locale <code>] [--title <title>] [--name <slug>] [--admin-email <email>] [--setup] [--yes] [--no-install] [--no-git] [--source <path>] [--cli-source <tarball>]",
    ]);
  });

  it("never names npx gato create or npm run gato", () => {
    expect(usage()).not.toContain("npx gato create");
    expect(usage()).not.toContain("npm run gato");
  });

  it("lists state sync and no kit sync", () => {
    const lines = linesOf(usage());
    expect(lines.filter((line) => line.endsWith("state sync"))).toHaveLength(1);
    expect(lines.filter((line) => line.includes("kit sync"))).toEqual([]);
  });

  it("documents --source and GATO_SOURCE only", () => {
    const text = usage();
    expect(text).toContain("[--source <path|url>]");
    expect(text).toContain("GATO_SOURCE");
    expect(text).not.toContain("--kit");
    expect(text).not.toContain("KIT_SOURCE");
    expect(text).not.toContain("WA_");
    expect(text).not.toContain("kitRepo");
    expect(text).not.toContain(".wa/");
  });

  it("has the exact update and source order lines", () => {
    const lines = linesOf(usage());
    expect(lines).toContain(
      "  npx gato update <version|latest> [--source <path|url>] [--dry-run] [--no-install]",
    );
    expect(lines).toContain(
      "then the gatoRepo from .gato/state.json at tag v<gatoVersion>.",
    );
  });

  it("has the exact line for skills link", () => {
    expect(linesOf(usage())).toContain("  npx gato skills link");
  });

  it("has the exact line for subfolder", () => {
    expect(linesOf(usage())).toContain("  npx gato subfolder");
  });
});

describe("runnableCommands", () => {
  const installed = { binInstalled: true, bundlePresent: true };
  const installedOnly = { binInstalled: true, bundlePresent: false };
  const bundleOnly = { binInstalled: false, bundlePresent: true };
  const nothing = { binInstalled: false, bundlePresent: false };

  it.each([
    ["the bin and the bundle", installed, "run npx gato generate"],
    ["the bin without the bundle", installedOnly, "run npx gato generate"],
    ["the bundle without the bin", bundleOnly, "run npm run gato -- generate"],
    [
      "neither the bin nor the bundle",
      nothing,
      "run npx --yes gato-cli@latest generate",
    ],
  ])("with %s names a command that runs there", (_name, project, expected) => {
    expect(runnableCommands("run npx gato generate", project)).toBe(expected);
  });

  it("replaces every occurrence with the bundle command", () => {
    expect(runnableCommands("npx gato a, npx gato b", bundleOnly)).toBe(
      "npm run gato -- a, npm run gato -- b",
    );
  });

  it("replaces every occurrence with the published package", () => {
    expect(runnableCommands("npx gato a\nnpx gato b", nothing)).toBe(
      "npx --yes gato-cli@latest a\nnpx --yes gato-cli@latest b",
    );
  });

  it.each([
    ["the bin and the bundle", installed],
    ["the bin without the bundle", installedOnly],
    ["the bundle without the bin", bundleOnly],
    ["neither the bin nor the bundle", nothing],
  ])("with %s keeps gato-cli and other package names", (_name, project) => {
    expect(runnableCommands("npx gato-cli@latest create x", project)).toBe(
      "npx gato-cli@latest create x",
    );
    expect(runnableCommands("npx gatos x", project)).toBe("npx gatos x");
  });
});

describe("runMetaCommand", () => {
  it("empty argv prints usage to stderr and exits 1", () => {
    const outcome = runMetaCommand([], npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(outcome?.stderr).toBe(usage());
    expect(
      outcome?.stderr?.startsWith("Usage: npx gato <command> [options]"),
    ).toBe(true);
  });

  it("empty argv for the bundle prints the same usage", () => {
    const outcome = runMetaCommand([], bundle);
    expect(outcome?.exitCode).toBe(1);
    expect(
      outcome?.stderr?.startsWith("Usage: npx gato <command> [options]"),
    ).toBe(true);
  });

  it.each([["help"], ["--help"], ["-h"]])(
    "%s prints usage to stdout and exits 0",
    (arg) => {
      const outcome = runMetaCommand([arg], npm);
      expect(outcome?.exitCode).toBe(0);
      expect(outcome?.stderr).toBeNull();
      expect(outcome?.stdout).toBe(usage());
      expect(
        outcome?.stdout?.startsWith("Usage: npx gato <command> [options]"),
      ).toBe(true);
    },
  );

  it.each([["help"], ["--help"], ["-h"]])(
    "%s for the bundle prints the same usage to stdout",
    (arg) => {
      const outcome = runMetaCommand([arg], bundle);
      expect(outcome?.stdout).toBe(usage());
      expect(
        outcome?.stdout?.startsWith("Usage: npx gato <command> [options]"),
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
    [["update", "latest"]],
    [["generate"]],
    [["state", "sync"]],
    [["skills", "link"]],
    [["doctor", "--files"]],
    [["doctor"]],
    [["eject", "src/a.ts", "--reason", "x"]],
    [["eject", "--undo", "src/a.ts"]],
    [["subfolder"]],
  ])("known command %j is left to the caller", (argv) => {
    expect(runMetaCommand(argv, npm)).toBeNull();
    expect(runMetaCommand(argv, bundle)).toBeNull();
  });

  it("unknown command prints error and usage to stderr and exits 1", () => {
    const outcome = runMetaCommand(["nope"], npm);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(outcome?.stderr).toBe("Unknown command: nope\n\n" + usage());
    expect(
      outcome?.stderr?.startsWith(
        "Unknown command: nope\n\nUsage: npx gato <command> [options]",
      ),
    ).toBe(true);
  });

  it("unknown command for the bundle appends the same usage", () => {
    const outcome = runMetaCommand(["nope"], bundle);
    expect(outcome?.exitCode).toBe(1);
    expect(outcome?.stdout).toBeNull();
    expect(
      outcome?.stderr?.startsWith(
        "Unknown command: nope\n\nUsage: npx gato <command> [options]",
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
      stderr: "Unknown command: skills nope\n\n" + usage(),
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
      stderr: "Unknown command: state\n\n" + usage(),
    });
  });

  it("state with another subcommand is unknown and names both words", () => {
    expect(runMetaCommand(["state", "link", "extra"], npm)).toEqual({
      exitCode: 1,
      stdout: null,
      stderr: "Unknown command: state link\n\n" + usage(),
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
      stdout: usage(),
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

  it("bundle without a source depends on any version, because its own may not be published", () => {
    expect(
      cliDependency({
        distribution: "bundle",
        version: "0.2.0",
        cliSource: null,
        cwd: "/w",
      }),
    ).toBe("*");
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
