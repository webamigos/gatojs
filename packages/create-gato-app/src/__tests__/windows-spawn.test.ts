import { test } from "@fast-check/vitest";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { quoteForCmdShim, spawnPlan } from "../windows-spawn.js";

const CMD_METACHARACTERS = new Set([
  "(",
  ")",
  "[",
  "]",
  "%",
  "!",
  "^",
  '"',
  "`",
  "<",
  ">",
  "&",
  "|",
  ";",
  ",",
  "*",
  "?",
  ":",
  " ",
]);

function removeCaretLevel(text: string): string {
  let result = "";
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "^" && index + 1 < text.length) {
      index += 1;
    }
    result += text[index];
  }
  return result;
}

function splitByMicrosoftCRuntime(commandLine: string): string[] {
  const parsed: string[] = [];
  let current = "";
  let started = false;
  let quoted = false;
  let backslashes = 0;
  for (const char of commandLine) {
    if (char === "\\") {
      backslashes += 1;
      started = true;
      continue;
    }
    if (char === '"') {
      current += "\\".repeat(Math.floor(backslashes / 2));
      if (backslashes % 2 === 1) {
        current += '"';
      } else {
        quoted = !quoted;
      }
      backslashes = 0;
      started = true;
      continue;
    }
    current += "\\".repeat(backslashes);
    backslashes = 0;
    if ((char === " " || char === "\t") && !quoted) {
      if (started) {
        parsed.push(current);
      }
      current = "";
      started = false;
      continue;
    }
    current += char;
    started = true;
  }
  current += "\\".repeat(backslashes);
  if (started) {
    parsed.push(current);
  }
  return parsed;
}

function hasBareMetacharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "^") {
      index += 1;
      continue;
    }
    if (CMD_METACHARACTERS.has(text[index] ?? "")) {
      return true;
    }
  }
  return false;
}

const hostileString = fc.string({
  unit: fc.oneof(
    fc.constantFrom(
      " ",
      '"',
      "\\",
      "&",
      "^",
      "%",
      "!",
      "|",
      "<",
      ">",
      "(",
      ")",
      ";",
      ",",
      "*",
      "?",
      "`",
      ":",
      "'",
      "@",
    ),
    fc.string({ minLength: 1, maxLength: 1 }),
  ),
  maxLength: 30,
});

describe("quoteForCmdShim", () => {
  it.each([
    ["admin@example.com", '^^^"admin@example.com^^^"'],
    ["", '^^^"^^^"'],
    ["a b", '^^^"a^^^ b^^^"'],
    ["it's", `^^^"it's^^^"`],
    ["a&b", '^^^"a^^^&b^^^"'],
    ["50%", '^^^"50^^^%^^^"'],
    ["hi!", '^^^"hi^^^!^^^"'],
    ["^", '^^^"^^^^^^^"'],
    ['say "hi"', '^^^"say^^^ \\^^^"hi\\^^^"^^^"'],
    ["C:\\dir\\", '^^^"C^^^:\\dir\\\\^^^"'],
    ['a\\"b', '^^^"a\\\\\\^^^"b^^^"'],
    ["%PATH:C=X%", '^^^"^^^%PATH^^^:C=X^^^%^^^"'],
    ["a:b", '^^^"a^^^:b^^^"'],
  ])("escapes %j as %j", (input, expected) => {
    expect(quoteForCmdShim(input)).toBe(expected);
  });

  it.each([
    ["a|b", '^^^"a^^^|b^^^"'],
    ["a<b>c", '^^^"a^^^<b^^^>c^^^"'],
    ["(x)[y]", '^^^"^^^(x^^^)^^^[y^^^]^^^"'],
    ["a;b,c", '^^^"a^^^;b^^^,c^^^"'],
    ["`*?", '^^^"^^^`^^^*^^^?^^^"'],
    ["a\\\\", '^^^"a\\\\\\\\^^^"'],
    ["a\\b", '^^^"a\\b^^^"'],
    ['\\\\"', '^^^"\\\\\\\\\\^^^"^^^"'],
  ])("escapes %j as %j by the same rules", (input, expected) => {
    expect(quoteForCmdShim(input)).toBe(expected);
  });

  test.prop([hostileString])(
    "two cmd caret passes and the C runtime split give back the original value",
    (value) => {
      const commandLine = removeCaretLevel(
        removeCaretLevel(quoteForCmdShim(value)),
      );
      expect(splitByMicrosoftCRuntime(commandLine)).toEqual([value]);
    },
  );

  test.prop([hostileString])(
    "the first cmd pass sees no bare metacharacter",
    (value) => {
      expect(
        hasBareMetacharacter(removeCaretLevel(quoteForCmdShim(value))),
      ).toBe(false);
    },
  );
});

const CMD_PREFIX = ["/d", "/s", "/v:off", "/c"];

describe("spawnPlan", () => {
  it("spawns the given ComSpec with /d /s /v:off /c and the quoted npm line on win32", () => {
    expect(
      spawnPlan("npm", ["install"], "win32", "C:\\Windows\\system32\\cmd.exe"),
    ).toEqual({
      command: "C:\\Windows\\system32\\cmd.exe",
      args: ["/d", "/s", "/v:off", "/c", '"npm ^^^"install^^^""'],
      windowsVerbatimArguments: true,
    });
  });

  it("runs npx through cmd with every argument quoted and space separated", () => {
    expect(
      spawnPlan(
        "npx",
        ["prisma", "migrate", "dev", "--name", "init"],
        "win32",
        "cmd.exe",
      ),
    ).toEqual({
      command: "cmd.exe",
      args: [
        "/d",
        "/s",
        "/v:off",
        "/c",
        '"npx ^^^"prisma^^^" ^^^"migrate^^^" ^^^"dev^^^" ^^^"--name^^^" ^^^"init^^^""',
      ],
      windowsVerbatimArguments: true,
    });
  });

  it("escapes user input such as an admin email inside the cmd line", () => {
    expect(
      spawnPlan(
        "npm",
        ["run", "admin:create", "--", "--email", "a&b@example.com"],
        "win32",
        "cmd.exe",
      ),
    ).toEqual({
      command: "cmd.exe",
      args: [
        "/d",
        "/s",
        "/v:off",
        "/c",
        '"npm ^^^"run^^^" ^^^"admin^^^:create^^^" ^^^"--^^^" ^^^"--email^^^" ^^^"a^^^&b@example.com^^^""',
      ],
      windowsVerbatimArguments: true,
    });
  });

  it("runs npm without arguments as the bare quoted command", () => {
    expect(spawnPlan("npm", [], "win32", "cmd.exe")).toEqual({
      command: "cmd.exe",
      args: ["/d", "/s", "/v:off", "/c", '"npm"'],
      windowsVerbatimArguments: true,
    });
  });

  it.each(["npm", "npx"])(
    "turns off delayed expansion, AutoRun and quote stripping heuristics for %s",
    (command) => {
      const plan = spawnPlan(command, ["x"], "win32", "cmd.exe");
      expect(plan.args.slice(0, 4)).toEqual(CMD_PREFIX);
    },
  );

  it("wraps the whole cmd line in exactly one outer pair of plain double quotes", () => {
    const plan = spawnPlan("npm", ["install"], "win32", "cmd.exe");
    expect(plan.args[4]).toBe('"npm ^^^"install^^^""');
    expect(plan.args[4]?.startsWith('"npm ')).toBe(true);
    expect(plan.args[4]?.endsWith('^^^""')).toBe(true);
  });

  it.each([
    ["undefined", undefined],
    ["empty", ""],
  ] as const)("falls back to cmd.exe when ComSpec is %s", (_label, comSpec) => {
    expect(spawnPlan("npm", ["install"], "win32", comSpec)).toEqual({
      command: "cmd.exe",
      args: ["/d", "/s", "/v:off", "/c", '"npm ^^^"install^^^""'],
      windowsVerbatimArguments: true,
    });
  });

  it.each([
    ["docker", ["info"]],
    ["git", ["add", "-A"]],
    ["gh", ["auth", "token"]],
    ["C:\\Program Files\\nodejs\\node.exe", ["gato.js"]],
  ])(
    "spawns %j directly on win32 without verbatim arguments",
    (command, args) => {
      expect(spawnPlan(command, args, "win32", "cmd.exe")).toEqual({
        command,
        args: [...args],
        windowsVerbatimArguments: false,
      });
    },
  );

  it.each([
    ["npm", ["install"], "linux"],
    ["npx", ["prisma"], "darwin"],
    ["npm", ["run", "admin:create", "--", "--email", "a&b @x.com"], "linux"],
  ] as const)("spawns %j %j directly on %s", (command, args, platform) => {
    expect(spawnPlan(command, [...args], platform, undefined)).toEqual({
      command,
      args: [...args],
      windowsVerbatimArguments: false,
    });
  });

  it("ignores ComSpec outside win32", () => {
    expect(spawnPlan("npm", ["install"], "linux", "cmd.exe")).toEqual({
      command: "npm",
      args: ["install"],
      windowsVerbatimArguments: false,
    });
  });

  it.each([
    ["npm", "a\nb"],
    ["npm", "a\rb"],
    ["npx", "a\nb"],
    ["npx", "a\rb"],
    ["npm", "\r\n"],
  ])("rejects a line break in a %s argument on win32: %j", (command, value) => {
    expect(() =>
      spawnPlan(command, ["run", value], "win32", "cmd.exe"),
    ).toThrow(TypeError);
    expect(() =>
      spawnPlan(command, ["run", value], "win32", "cmd.exe"),
    ).toThrow(/line break/);
  });

  it.each([
    ["npm", "linux"],
    ["npx", "darwin"],
  ] as const)(
    "passes line breaks through for %s on %s",
    (command, platform) => {
      expect(
        spawnPlan(command, ["--email", "a\nb\rc"], platform, undefined),
      ).toEqual({
        command,
        args: ["--email", "a\nb\rc"],
        windowsVerbatimArguments: false,
      });
    },
  );

  it("passes line breaks through for git on win32", () => {
    expect(
      spawnPlan("git", ["commit", "-m", "a\nb\rc"], "win32", "cmd.exe"),
    ).toEqual({
      command: "git",
      args: ["commit", "-m", "a\nb\rc"],
      windowsVerbatimArguments: false,
    });
  });

  it("returns a new args array and leaves the input untouched", () => {
    const args = ["add", "-A"];
    const plan = spawnPlan("git", args, "win32", "cmd.exe");
    expect(plan.args).not.toBe(args);
    expect(args).toEqual(["add", "-A"]);

    const npmArgs = ["install"];
    const npmPlan = spawnPlan("npm", npmArgs, "win32", "cmd.exe");
    expect(npmPlan.args).not.toBe(npmArgs);
    expect(npmArgs).toEqual(["install"]);

    const linuxArgs = ["install"];
    const linuxPlan = spawnPlan("npm", linuxArgs, "linux", undefined);
    expect(linuxPlan.args).not.toBe(linuxArgs);
    expect(linuxArgs).toEqual(["install"]);
  });

  test.prop([
    fc.constantFrom("npm", "npx", "git", "docker"),
    fc.array(hostileString, { maxLength: 5 }),
    fc.constantFrom<NodeJS.Platform>("linux", "darwin"),
    fc.constantFrom(undefined, "", "cmd.exe"),
  ])(
    "never uses cmd or changes arguments outside win32",
    (command, args, platform, comSpec) => {
      expect(spawnPlan(command, args, platform, comSpec)).toEqual({
        command,
        args,
        windowsVerbatimArguments: false,
      });
    },
  );
});
