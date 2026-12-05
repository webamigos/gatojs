export function renderAgentsProject(input: { projectName: string }): string {
  return [
    "# AGENTS.project.md",
    "",
    `Project: ${input.projectName.replace(/\r\n|\n|\r/g, " ")}`,
    "",
    "Project rules written here win over generic advice in `AGENTS.md`, never over the hard rules in `CLAUDE.md`.",
    "",
    "Task mode: light",
    "",
    'To turn on mutation testing for every task, replace the line "Task mode: light" above with "Task mode: strict".',
    "",
    "Start a new feature with the `gato-spec` skill (`.agents/skills/gato-spec/SKILL.md`).",
    "",
    "## Project rules",
    "",
    "## Glossary",
    "",
    "## Commands",
    "",
  ].join("\n");
}
