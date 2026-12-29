import { upToRepositoryRoot } from "../manifest/repository-path.js";

export const INVALID_SETTINGS_JSON = Symbol("invalid settings json");

export type AgentsDoctorInput = {
  phase: string | null;
  settings: unknown | null;
  skillDirs: string[];
  skillLinks: string[];
  agentsMdBytes: number | null;
  repository?: { prefix: string; rootSettings: unknown | null } | null;
};

export const REQUIRED_HOOKS = [
  "block-comments",
  "protect-tests",
  "protect-gato-files",
];
const AGENTS_MD_LIMIT_BYTES = 31744;
const TASK_MODE_LINE = "Task mode: run npm run task:mode";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function preToolUseCommands(settings: unknown): string[] {
  if (!isRecord(settings) || !isRecord(settings.hooks)) {
    return [];
  }
  const groups = settings.hooks.PreToolUse;
  if (!Array.isArray(groups)) {
    return [];
  }
  return groups
    .flatMap((group) =>
      isRecord(group) && Array.isArray(group.hooks) ? group.hooks : [],
    )
    .flatMap((hook) =>
      isRecord(hook) && typeof hook.command === "string" ? [hook.command] : [],
    );
}

function runsShippedScript(command: string, hook: string): boolean {
  return new RegExp(
    `(?:^|[\\s"'/])\\.claude/hooks/${hook}\\.mjs(?=$|[\\s"';&|])`,
  ).test(command);
}

function escapedForRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function runsProjectScript(
  command: string,
  prefix: string,
  hook: string,
): boolean {
  return new RegExp(
    `(?:^|[\\s"'])(?:\\$CLAUDE_PROJECT_DIR/|\\$\\{CLAUDE_PROJECT_DIR\\}/|\\./)?${escapedForRegExp(prefix)}/\\.claude/hooks/${hook}\\.mjs(?=$|[\\s"';&|])`,
  ).test(command);
}

function rootSessionWarnings(
  repository: AgentsDoctorInput["repository"],
): string[] {
  if (repository === null || repository === undefined) {
    return [];
  }
  const { prefix, rootSettings } = repository;
  const commands = hooksDisabled(rootSettings)
    ? []
    : preToolUseCommands(rootSettings);
  const covered = REQUIRED_HOOKS.every((hook) =>
    commands.some((command) => runsProjectScript(command, prefix, hook)),
  );
  return covered
    ? []
    : [
        `A session started in the repository root does not run the hooks of ${prefix}/.claude/settings.json. Start the agent in ${prefix}/, or add the block that npx gato subfolder prints to ${upToRepositoryRoot(prefix)}/.claude/settings.json.`,
      ];
}

function hooksDisabled(settings: unknown): boolean {
  return isRecord(settings) && settings.disableAllHooks === true;
}

function settingsProblems(settings: unknown): string[] {
  if (settings === null) {
    return [".claude/settings.json is missing"];
  }
  if (settings === INVALID_SETTINGS_JSON) {
    return [".claude/settings.json is not valid JSON"];
  }
  const disabled = hooksDisabled(settings)
    ? [
        ".claude/settings.json sets disableAllHooks to true; the project hooks do not run",
      ]
    : [];
  const commands = preToolUseCommands(settings);
  const missing = REQUIRED_HOOKS.filter(
    (hook) => !commands.some((command) => runsShippedScript(command, hook)),
  );
  const absent =
    missing.length === 0
      ? []
      : [
          `.claude/settings.json has no PreToolUse hook for ${missing.join(", ")}`,
        ];
  return [...disabled, ...absent];
}

export function agentsReport(input: AgentsDoctorInput): {
  exitCode: 0 | 1;
  lines: string[];
} {
  const problems = [
    ...settingsProblems(input.settings),
    ...(input.agentsMdBytes !== null &&
    input.agentsMdBytes > AGENTS_MD_LIMIT_BYTES
      ? [
          `AGENTS.md is ${input.agentsMdBytes} bytes; the limit is ${AGENTS_MD_LIMIT_BYTES}`,
        ]
      : []),
  ];
  const warnings = [
    ...(input.phase === null
      ? []
      : [
          `phase file present: ${input.phase}; remove it when no implementer is running`,
        ]),
    ...input.skillDirs
      .filter((name) => !input.skillLinks.includes(name))
      .map(
        (name) => `no Claude link for ${name}; run npm run gato -- skills link`,
      ),
    ...rootSessionWarnings(input.repository),
  ];
  const lines = [...problems, ...warnings];
  return {
    exitCode: problems.length === 0 ? 0 : 1,
    lines: [
      ...(problems.length === 0 && warnings.length === 0
        ? ["Agent setup: no problems"]
        : lines),
      TASK_MODE_LINE,
    ],
  };
}
