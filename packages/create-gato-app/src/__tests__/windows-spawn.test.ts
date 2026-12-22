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
    ["C:\\dir\\", '^^^"C:\\dir\\\\^^^"'],
    ['a\\"b', '^^^"a\\\\\\^^^"b^^^"'],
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

describe("spawnPlan", () => {
  it("runs npm through the shell with the arguments joined into the command", () => {
    expect(spawnPlan("npm", ["install"], "win32")).toEqual({
      command: 'npm ^^^"install^^^"',
      args: [],
      shell: true,
    });
  });

  it("runs npx through the shell with every argument quoted and space separated", () => {
    expect(
      spawnPlan("npx", ["prisma", "migrate", "dev", "--name", "init"], "win32"),
    ).toEqual({
      command:
        'npx ^^^"prisma^^^" ^^^"migrate^^^" ^^^"dev^^^" ^^^"--name^^^" ^^^"init^^^"',
      args: [],
      shell: true,
    });
  });

  it("escapes user input such as an admin email for the shell", () => {
    expect(
      spawnPlan(
        "npm",
        ["run", "admin:create", "--", "--email", "a&b@example.com"],
        "win32",
      ),
    ).toEqual({
      command:
        'npm ^^^"run^^^" ^^^"admin:create^^^" ^^^"--^^^" ^^^"--email^^^" ^^^"a^^^&b@example.com^^^"',
      args: [],
      shell: true,
    });
  });

  it("runs npm without arguments as the bare command through the shell", () => {
    expect(spawnPlan("npm", [], "win32")).toEqual({
      command: "npm",
      args: [],
      shell: true,
    });
  });

  it.each([
    ["docker", ["info"]],
    ["git", ["add", "-A"]],
    ["gh", ["auth", "token"]],
    ["C:\\Program Files\\nodejs\\node.exe", ["gato.js"]],
  ])("spawns %j directly on win32", (command, args) => {
    expect(spawnPlan(command, args, "win32")).toEqual({
      command,
      args: [...args],
      shell: false,
    });
  });

  it.each([
    ["npm", ["install"], "linux"],
    ["npx", ["prisma"], "darwin"],
    ["npm", ["run", "admin:create", "--", "--email", "a&b @x.com"], "linux"],
  ] as const)("spawns %j directly on %s", (command, args, platform) => {
    expect(spawnPlan(command, [...args], platform)).toEqual({
      command,
      args: [...args],
      shell: false,
    });
  });

  it("returns a new args array and leaves the input untouched", () => {
    const args = ["add", "-A"];
    const plan = spawnPlan("git", args, "win32");
    expect(plan.args).not.toBe(args);
    expect(args).toEqual(["add", "-A"]);

    const npmArgs = ["install"];
    const npmPlan = spawnPlan("npm", npmArgs, "win32");
    expect(npmPlan.args).not.toBe(npmArgs);
    expect(npmArgs).toEqual(["install"]);

    const linuxArgs = ["install"];
    const linuxPlan = spawnPlan("npm", linuxArgs, "linux");
    expect(linuxPlan.args).not.toBe(linuxArgs);
    expect(linuxArgs).toEqual(["install"]);
  });

  test.prop([
    fc.constantFrom("npm", "npx", "git", "docker"),
    fc.array(hostileString, { maxLength: 5 }),
    fc.constantFrom<NodeJS.Platform>("linux", "darwin"),
  ])(
    "never uses a shell or changes arguments outside win32",
    (command, args, platform) => {
      expect(spawnPlan(command, args, platform)).toEqual({
        command,
        args,
        shell: false,
      });
    },
  );
});
