export function renderAgentsProject(input: { projectName: string }): string {
  return [
    "# AGENTS.project.md",
    "",
    `Project: ${input.projectName}`,
    "",
    "Project rules written here win over generic advice in `AGENTS.md`, never over the hard rules in `CLAUDE.md`.",
    "",
    "Task mode: light",
    "",
    "Setting Task mode: strict on its own line turns on mutation testing for every task.",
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
