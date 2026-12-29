import { fc, test } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";
import {
  agentsReport,
  INVALID_SETTINGS_JSON,
  type AgentsDoctorInput,
} from "../agents.js";

const TASK_MODE_LINE = "Task mode: run npm run task:mode";
const HOOKS = ["block-comments", "protect-tests", "protect-gato-files"];

type SettingsFixture = { hooks: Record<string, unknown[]> };

function settingsWith(
  hooks: string[],
  event: string = "PreToolUse",
): SettingsFixture {
  return {
    hooks: {
      [event]: [
        {
          matcher: "Edit|Write",
          hooks: hooks.map((hook) => ({
            type: "command",
            command: `node "$CLAUDE_PROJECT_DIR/.claude/hooks/${hook}.mjs"`,
          })),
        },
      ],
    },
  };
}

function input(overrides: Partial<AgentsDoctorInput> = {}): AgentsDoctorInput {
  return {
    phase: null,
    settings: settingsWith(HOOKS),
    skillDirs: ["gato-task"],
    skillLinks: ["gato-task"],
    agentsMdBytes: 24093,
    repository: null,
    ...overrides,
  };
}

function joined(lines: string[]): string {
  return lines.join("\n");
}

describe("agentsReport: a healthy setup", () => {
  it("exits 0 and prints the no-problems line first", () => {
    const result = agentsReport(input());
    expect(result.exitCode).toBe(0);
    expect(result.lines[0]).toBe("Agent setup: no problems");
  });

  it("prints exactly the no-problems line and the task mode line", () => {
    expect(agentsReport(input()).lines).toEqual([
      "Agent setup: no problems",
      TASK_MODE_LINE,
    ]);
  });

  it("ends with the task mode line", () => {
    const lines = agentsReport(input()).lines;
    expect(lines[lines.length - 1]).toBe(TASK_MODE_LINE);
  });

  it("accepts an absent AGENTS.md size as no problem", () => {
    expect(agentsReport(input({ agentsMdBytes: null })).exitCode).toBe(0);
  });
});

describe("agentsReport: the phase file", () => {
  it("warns about a present phase file and still exits 0", () => {
    const result = agentsReport(input({ phase: "implement" }));
    expect(result.exitCode).toBe(0);
    expect(result.lines).toContain(
      "phase file present: implement; remove it when no implementer is running",
    );
  });

  it("keeps the exit code 0 for a phase file with other content", () => {
    const result = agentsReport(input({ phase: "review" }));
    expect(result.exitCode).toBe(0);
    expect(result.lines).toContain(
      "phase file present: review; remove it when no implementer is running",
    );
  });

  it("prints no phase line when there is no phase file", () => {
    expect(joined(agentsReport(input()).lines)).not.toContain("phase file");
  });

  it("ends with the task mode line next to a phase warning", () => {
    const lines = agentsReport(input({ phase: "implement" })).lines;
    expect(lines[lines.length - 1]).toBe(TASK_MODE_LINE);
  });
});

describe("agentsReport: .claude/settings.json", () => {
  it("exits 1 and says the file is missing when settings is null", () => {
    const result = agentsReport(input({ settings: null }));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(".claude/settings.json is missing");
    expect(result.lines).not.toContain("Agent setup: no problems");
  });

  it("exits 1 and names protect-tests when that hook is absent", () => {
    const result = agentsReport(
      input({
        settings: settingsWith(["block-comments", "protect-gato-files"]),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(joined(result.lines)).toContain("protect-tests");
    expect(joined(result.lines)).not.toContain("block-comments");
    expect(joined(result.lines)).not.toContain("protect-gato-files");
  });

  it("exits 1 and names block-comments when that hook is absent", () => {
    const result = agentsReport(
      input({
        settings: settingsWith(["protect-tests", "protect-gato-files"]),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(joined(result.lines)).toContain("block-comments");
    expect(joined(result.lines)).not.toContain("protect-tests");
    expect(joined(result.lines)).not.toContain("protect-gato-files");
  });

  it("exits 1 and names protect-gato-files when that hook is absent", () => {
    const result = agentsReport(
      input({ settings: settingsWith(["block-comments", "protect-tests"]) }),
    );
    expect(result.exitCode).toBe(1);
    expect(joined(result.lines)).toContain("protect-gato-files");
    expect(joined(result.lines)).not.toContain("block-comments");
    expect(joined(result.lines)).not.toContain("protect-tests");
  });

  it("names every missing hook when settings has no hooks at all", () => {
    const result = agentsReport(input({ settings: {} }));
    expect(result.exitCode).toBe(1);
    expect(joined(result.lines)).toContain("block-comments");
    expect(joined(result.lines)).toContain("protect-tests");
    expect(joined(result.lines)).toContain("protect-gato-files");
  });

  it("does not count a hook that is listed only under another event", () => {
    const result = agentsReport(
      input({
        settings: {
          hooks: {
            ...settingsWith(["block-comments", "protect-gato-files"]).hooks,
            PostToolUse: [
              {
                hooks: [
                  {
                    type: "command",
                    command: "node .claude/hooks/protect-tests.mjs",
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(joined(result.lines)).toContain("protect-tests");
  });

  it("does not count block-comments listed only under another event", () => {
    const result = agentsReport(
      input({ settings: settingsWith(HOOKS, "SessionStart") }),
    );
    expect(result.exitCode).toBe(1);
    expect(joined(result.lines)).toContain("block-comments");
  });

  it.each([
    ["a string", "settings"],
    ["a number", 42],
    ["an array", []],
    ["a boolean", true],
    ["hooks that is a string", { hooks: "none" }],
    ["PreToolUse that is not a list", { hooks: { PreToolUse: "x" } }],
    ["PreToolUse entries without hooks", { hooks: { PreToolUse: [{}, 1] } }],
  ])("exits 1 for settings that is %s", (_name, settings) => {
    const result = agentsReport(input({ settings }));
    expect(result.exitCode).toBe(1);
    expect(result.lines).not.toContain("Agent setup: no problems");
  });
});

describe("agentsReport: Claude skill links", () => {
  it("warns about a skill without a link and still exits 0", () => {
    const result = agentsReport(
      input({ skillDirs: ["gato-task"], skillLinks: [] }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.lines).toContain(
      "no Claude link for gato-task; run npm run gato -- skills link",
    );
  });

  it("names only the skills that lack a link", () => {
    const result = agentsReport(
      input({
        skillDirs: ["gato-task", "gato-spec"],
        skillLinks: ["gato-task"],
      }),
    );
    expect(result.lines).toContain(
      "no Claude link for gato-spec; run npm run gato -- skills link",
    );
    expect(joined(result.lines)).not.toContain("no Claude link for gato-task");
  });

  it("prints one line per unlinked skill", () => {
    const result = agentsReport(
      input({ skillDirs: ["a-skill", "b-skill"], skillLinks: [] }),
    );
    expect(result.lines).toContain(
      "no Claude link for a-skill; run npm run gato -- skills link",
    );
    expect(result.lines).toContain(
      "no Claude link for b-skill; run npm run gato -- skills link",
    );
  });

  it("ignores a link that has no skill directory", () => {
    const result = agentsReport(
      input({ skillDirs: [], skillLinks: ["leftover"] }),
    );
    expect(result.exitCode).toBe(0);
    expect(result.lines).toEqual(["Agent setup: no problems", TASK_MODE_LINE]);
  });
});

describe("agentsReport: the AGENTS.md budget", () => {
  it("accepts exactly 31744 bytes", () => {
    const result = agentsReport(input({ agentsMdBytes: 31744 }));
    expect(result.exitCode).toBe(0);
    expect(result.lines[0]).toBe("Agent setup: no problems");
  });

  it("exits 1 for 31745 bytes and prints the size and the limit", () => {
    const result = agentsReport(input({ agentsMdBytes: 31745 }));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(
      "AGENTS.md is 31745 bytes; the limit is 31744",
    );
  });

  it("accepts 31743 bytes", () => {
    expect(agentsReport(input({ agentsMdBytes: 31743 })).exitCode).toBe(0);
  });
});

describe("agentsReport: several problems", () => {
  it("prints both a missing settings file and an exceeded budget", () => {
    const result = agentsReport(
      input({ settings: null, agentsMdBytes: 31745 }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(".claude/settings.json is missing");
    expect(result.lines).toContain(
      "AGENTS.md is 31745 bytes; the limit is 31744",
    );
  });

  it("prints a settings problem and a warning together", () => {
    const result = agentsReport(
      input({ settings: null, phase: "implement", skillLinks: [] }),
    );
    expect(result.lines).toContain(".claude/settings.json is missing");
    expect(result.lines).toContain(
      "phase file present: implement; remove it when no implementer is running",
    );
    expect(result.lines).toContain(
      "no Claude link for gato-task; run npm run gato -- skills link",
    );
  });

  it("names two missing hooks together", () => {
    const result = agentsReport(
      input({ settings: settingsWith(["block-comments"]) }),
    );
    expect(joined(result.lines)).toContain("protect-tests");
    expect(joined(result.lines)).toContain("protect-gato-files");
  });

  it("warnings alone never raise the exit code", () => {
    const result = agentsReport(
      input({ phase: "implement", skillDirs: ["a", "b"], skillLinks: [] }),
    );
    expect(result.exitCode).toBe(0);
  });
});

const settingsArbitrary = fc.oneof(
  fc.constant(null),
  fc.constant("not an object"),
  fc.constant({}),
  fc
    .tuple(fc.boolean(), fc.boolean(), fc.boolean())
    .map(([comments, tests, gato]) => ({
      present: [comments, tests, gato],
      value: settingsWith(
        [
          comments ? "block-comments" : null,
          tests ? "protect-tests" : null,
          gato ? "protect-gato-files" : null,
        ].filter((hook): hook is string => hook !== null),
      ),
    })),
);

describe("agentsReport: invariants", () => {
  test.prop([
    settingsArbitrary,
    fc.option(fc.integer({ min: 0, max: 40000 }), { nil: null }),
    fc.option(fc.string({ maxLength: 12 }), { nil: null }),
    fc.array(fc.constantFrom("a", "b", "c"), { maxLength: 3 }),
    fc.array(fc.constantFrom("a", "b", "c"), { maxLength: 3 }),
  ])(
    "exits 1 exactly when settings is unhealthy or the budget is exceeded",
    (settingsCase, bytes, phase, skillDirs, skillLinks) => {
      const settings =
        settingsCase !== null &&
        typeof settingsCase === "object" &&
        "present" in settingsCase
          ? settingsCase.value
          : settingsCase;
      const settingsHealthy =
        settingsCase !== null &&
        typeof settingsCase === "object" &&
        "present" in settingsCase &&
        settingsCase.present[0] &&
        settingsCase.present[1] &&
        settingsCase.present[2];
      const overBudget = bytes !== null && bytes > 31744;
      const result = agentsReport({
        phase,
        settings,
        skillDirs,
        skillLinks,
        agentsMdBytes: bytes,
      });
      expect(result.exitCode).toBe(!settingsHealthy || overBudget ? 1 : 0);
      expect(result.lines[result.lines.length - 1]).toBe(TASK_MODE_LINE);
    },
  );
});

const ALL_MISSING_LINE =
  ".claude/settings.json has no PreToolUse hook for block-comments, protect-tests, protect-gato-files";

const JUNK_GROUPS: unknown[] = [
  null,
  5,
  "x",
  [],
  { hooks: "x" },
  { hooks: [null, 5, "x", { command: 5 }, { command: null }] },
];

describe("agentsReport: malformed hook entries", () => {
  it("reports all three hooks missing for junk PreToolUse entries without throwing", () => {
    const result = agentsReport(
      input({ settings: { hooks: { PreToolUse: JUNK_GROUPS } } }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(ALL_MISSING_LINE);
  });

  it("names only the other two hooks when junk is mixed with a valid protect-tests group", () => {
    const result = agentsReport(
      input({
        settings: {
          hooks: {
            PreToolUse: [
              ...JUNK_GROUPS,
              {
                hooks: [
                  {
                    type: "command",
                    command: "node .claude/hooks/protect-tests.mjs",
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(
      ".claude/settings.json has no PreToolUse hook for block-comments, protect-gato-files",
    );
  });

  it("reports all three missing for settings that is an empty array", () => {
    const result = agentsReport(input({ settings: [] }));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(ALL_MISSING_LINE);
  });

  it("reports all three missing for hooks that is an empty array", () => {
    const result = agentsReport(input({ settings: { hooks: [] } }));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(ALL_MISSING_LINE);
  });
});

describe("agentsReport: the exact missing-hook line", () => {
  it("lists all three hooks in the required order", () => {
    expect(agentsReport(input({ settings: {} })).lines).toContain(
      ALL_MISSING_LINE,
    );
  });

  it("lists a single missing hook alone", () => {
    expect(
      agentsReport(
        input({
          settings: settingsWith(["block-comments", "protect-gato-files"]),
        }),
      ).lines,
    ).toContain(
      ".claude/settings.json has no PreToolUse hook for protect-tests",
    );
  });
});

const DISABLED_LINE =
  ".claude/settings.json sets disableAllHooks to true; the project hooks do not run";

function settingsRunning(commands: string[]): SettingsFixture {
  return {
    hooks: {
      PreToolUse: [
        {
          matcher: "Edit|Write",
          hooks: commands.map((command) => ({ type: "command", command })),
        },
      ],
    },
  };
}

describe("agentsReport: disableAllHooks", () => {
  it("exits 1 with the literal line when disableAllHooks is true", () => {
    const result = agentsReport(
      input({ settings: { ...settingsWith(HOOKS), disableAllHooks: true } }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(DISABLED_LINE);
    expect(result.lines).not.toContain("Agent setup: no problems");
  });

  it("accepts disableAllHooks set to false", () => {
    const result = agentsReport(
      input({ settings: { ...settingsWith(HOOKS), disableAllHooks: false } }),
    );
    expect(result.exitCode).toBe(0);
    expect(joined(result.lines)).not.toContain("disableAllHooks");
  });

  it("does not treat a string true as disabling the hooks", () => {
    const result = agentsReport(
      input({ settings: { ...settingsWith(HOOKS), disableAllHooks: "true" } }),
    );
    expect(result.exitCode).toBe(0);
  });

  it("prints the disabled line together with a missing hook line", () => {
    const result = agentsReport(input({ settings: { disableAllHooks: true } }));
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(DISABLED_LINE);
    expect(result.lines).toContain(
      ".claude/settings.json has no PreToolUse hook for block-comments, protect-tests, protect-gato-files",
    );
  });
});

describe("agentsReport: a hook counts only when it runs the shipped script", () => {
  it.each([
    "node .claude/hooks/protect-tests.mjs",
    'node "$CLAUDE_PROJECT_DIR/.claude/hooks/protect-tests.mjs"',
    "node $CLAUDE_PROJECT_DIR/.claude/hooks/protect-tests.mjs",
    'node "$CLAUDE_PROJECT_DIR"/.claude/hooks/protect-tests.mjs',
    "node .claude/hooks/protect-tests.mjs --strict",
  ])("accepts the command %s", (command) => {
    const result = agentsReport(
      input({
        settings: settingsRunning([
          "node .claude/hooks/block-comments.mjs",
          command,
          "node .claude/hooks/protect-gato-files.mjs",
        ]),
      }),
    );
    expect(result.exitCode).toBe(0);
  });

  it("rejects an echo that only mentions the hook names", () => {
    const result = agentsReport(
      input({
        settings: settingsRunning([
          "echo block-comments protect-tests protect-gato-files",
        ]),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(
      ".claude/settings.json has no PreToolUse hook for block-comments, protect-tests, protect-gato-files",
    );
  });

  it.each([
    "node .claude/hooks/protect-tests.mjs.bak",
    "node .claude/hooks/my-protect-tests.mjs",
    "node .claude/hooks/protect-tests.mjsx",
    "node .claude/hooks/protect-tests.mjs.bak && true",
    "node other/protect-tests.mjs",
  ])("rejects the command %s for protect-tests", (command) => {
    const result = agentsReport(
      input({
        settings: settingsRunning([
          "node .claude/hooks/block-comments.mjs",
          command,
          "node .claude/hooks/protect-gato-files.mjs",
        ]),
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(
      ".claude/settings.json has no PreToolUse hook for protect-tests",
    );
  });
});

const ROOT_SESSION_FRONTEND =
  "A session started in the repository root does not run the hooks of frontend/.claude/settings.json. Start the agent in frontend/, or add the block that npx gato subfolder prints to ../.claude/settings.json.";

function rootSettingsNaming(commands: string[]): SettingsFixture {
  return {
    hooks: {
      PreToolUse: [
        {
          matcher: "Edit|Write",
          hooks: commands.map((command) => ({ type: "command", command })),
        },
      ],
    },
  };
}

const FRONTEND_HOOK_COMMANDS = [
  'node "$CLAUDE_PROJECT_DIR/frontend/.claude/hooks/block-comments.mjs"',
  'node "$CLAUDE_PROJECT_DIR/frontend/.claude/hooks/protect-tests.mjs"',
  'node "$CLAUDE_PROJECT_DIR/frontend/.claude/hooks/protect-gato-files.mjs"',
];

describe("agentsReport: a project in a subfolder of its repository", () => {
  it("warns when the repository root has no .claude/settings.json", () => {
    const result = agentsReport(
      input({ repository: { prefix: "frontend", rootSettings: null } }),
    );
    expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
  });

  it("keeps exit code 0 for that warning", () => {
    const result = agentsReport(
      input({ repository: { prefix: "frontend", rootSettings: null } }),
    );
    expect(result.exitCode).toBe(0);
  });

  it("keeps exit code 1 of another problem next to that warning", () => {
    const result = agentsReport(
      input({
        settings: null,
        repository: { prefix: "frontend", rootSettings: null },
      }),
    );
    expect(result.exitCode).toBe(1);
    expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
  });

  it("warns when the root settings are not valid JSON", () => {
    const result = agentsReport(
      input({
        repository: { prefix: "frontend", rootSettings: INVALID_SETTINGS_JSON },
      }),
    );
    expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
    expect(result.exitCode).toBe(0);
  });

  it("warns when the root settings run only the root's own hooks", () => {
    const result = agentsReport(
      input({
        repository: { prefix: "frontend", rootSettings: settingsWith(HOOKS) },
      }),
    );
    expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
  });

  it.each(FRONTEND_HOOK_COMMANDS.map((command, index) => [index, command]))(
    "warns when the root settings lack hook %i of three",
    (index) => {
      const result = agentsReport(
        input({
          repository: {
            prefix: "frontend",
            rootSettings: rootSettingsNaming(
              FRONTEND_HOOK_COMMANDS.filter((_command, at) => at !== index),
            ),
          },
        }),
      );
      expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
    },
  );

  it("warns when the hooks name another folder that ends in frontend", () => {
    const result = agentsReport(
      input({
        repository: {
          prefix: "frontend",
          rootSettings: rootSettingsNaming(
            FRONTEND_HOOK_COMMANDS.map((command) =>
              command.replace("/frontend/", "/old-frontend/"),
            ),
          ),
        },
      }),
    );
    expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
  });

  it("says nothing when the root settings run all three hooks of frontend", () => {
    const result = agentsReport(
      input({
        repository: {
          prefix: "frontend",
          rootSettings: rootSettingsNaming(FRONTEND_HOOK_COMMANDS),
        },
      }),
    );
    expect(result).toEqual({
      exitCode: 0,
      lines: ["Agent setup: no problems", TASK_MODE_LINE],
    });
  });

  it("accepts the braces form of CLAUDE_PROJECT_DIR", () => {
    const result = agentsReport(
      input({
        repository: {
          prefix: "frontend",
          rootSettings: rootSettingsNaming(
            HOOKS.map(
              (hook) =>
                `node "\${CLAUDE_PROJECT_DIR}/frontend/.claude/hooks/${hook}.mjs"`,
            ),
          ),
        },
      }),
    );
    expect(result.lines).not.toContain(ROOT_SESSION_FRONTEND);
  });

  it("still needs all three hooks in the braces form", () => {
    const result = agentsReport(
      input({
        repository: {
          prefix: "frontend",
          rootSettings: rootSettingsNaming([
            'node "${CLAUDE_PROJECT_DIR}/frontend/.claude/hooks/block-comments.mjs"',
            'node "${CLAUDE_PROJECT_DIR}/frontend/.claude/hooks/protect-tests.mjs"',
          ]),
        },
      }),
    );
    expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
  });

  it("accepts the hooks of a folder with a dot in its name", () => {
    const result = agentsReport(
      input({
        repository: {
          prefix: "web.app",
          rootSettings: rootSettingsNaming(
            HOOKS.map(
              (hook) =>
                `node "$CLAUDE_PROJECT_DIR/web.app/.claude/hooks/${hook}.mjs"`,
            ),
          ),
        },
      }),
    );
    expect(result.lines.join("\n")).not.toContain(
      "A session started in the repository root",
    );
  });

  it("warns when the root settings disable all hooks", () => {
    const result = agentsReport(
      input({
        repository: {
          prefix: "frontend",
          rootSettings: {
            ...rootSettingsNaming(FRONTEND_HOOK_COMMANDS),
            disableAllHooks: true,
          },
        },
      }),
    );
    expect(result.lines).toContain(ROOT_SESSION_FRONTEND);
  });

  it("names a deeper folder and the root two levels up", () => {
    const result = agentsReport(
      input({ repository: { prefix: "apps/web", rootSettings: null } }),
    );
    expect(result.lines).toContain(
      "A session started in the repository root does not run the hooks of apps/web/.claude/settings.json. Start the agent in apps/web/, or add the block that npx gato subfolder prints to ../../.claude/settings.json.",
    );
  });

  it("checks nothing at the root of a repository or outside one", () => {
    expect(agentsReport(input({ repository: null }))).toEqual({
      exitCode: 0,
      lines: ["Agent setup: no problems", TASK_MODE_LINE],
    });
  });
});
