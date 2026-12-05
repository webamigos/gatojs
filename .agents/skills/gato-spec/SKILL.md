---
name: gato-spec
description: Turn a feature idea into a written spec for a GatoJS project - goals, non-goals, a verified current state, decisions with alternatives and a recommendation, open questions. Use before planning a feature. Triggers - "write a spec", "spec this feature", "design this feature", "napisz spec", "napisz specyfikację", "zaprojektuj funkcję".
---

# A spec for a feature

A spec turns an idea into decisions before any plan or code exists. The next step is the `gato-plan` skill (`.agents/skills/gato-plan/SKILL.md`).

## Output

Write `docs/specs/YYYY-MM-DD-<slug>.md` (today's date, a short English slug) from `.agents/skills/gato-spec/template.md`. Create `docs/specs/` when it is missing. Specs are committed documents: never put them under the git-ignored state directory. The documents are English unless the project says otherwise; `locales` in the project's state file are the app's languages, not the documents'.

## Steps

1. **Brief.** Restate the idea in a few lines. Questions follow the rules in Asking the user.
2. **Read the code.** Read `AGENTS.md`, `AGENTS.project.md` when it exists, the modules and files the idea touches.
3. **Validate the current state.** Fill the "Current state" table: every claim is `verified` (you read the file or ran the command), `assumed` (not checked yet) or `wrong` (checked and false, with the correction). An `assumed` row must become `verified` or an open question before the spec is done.
4. **Decide.** Every decision lists the alternatives and a recommendation with the reason.
5. **Ask.** Follow Asking the user. Every open question carries a recommendation, so the owner can answer "yes".
6. **Messages.** Messages visible to users of the feature are i18n keys with `pl` and `en` text from the start (`src/features/<x>/i18n/{pl,en}.json`), never literals in code. Say so in the spec's decisions.
7. **Hand over.** Report the path and the open questions. Do not start the plan until the owner answered them or accepted the recommendations.

## Asking the user

**When to ask.** Ask about decisions that belong to the user: when the scope is unclear before writing, and for security, data, public API, backward compatibility, cost, what users see, and equal alternatives.

**When not to ask.** Facts that can be read in the repository are checked, not asked. Trivial choices are decided with a recommendation; do not block on them.

**How to ask.** Ask in batches of at most 4 questions, each with 2 to 4 options. Put the recommended option first and mark it (Recommended), with one sentence on the consequence of each option. Use the agent's own question tool when it has one (for example AskUserQuestion) and otherwise a numbered list in the chat, then wait for the answer.

**When nobody can answer.** In a subagent, an orchestrated run or CI, do not guess and do not block. Write the questions under Open questions, each with a recommendation, and report them to the caller.

**Record the answers.** A decision made by the user goes under Decisions with a line `Decided by: <who>, <YYYY-MM-DD>`, and the question is removed from Open questions. The spec status becomes accepted only when the user answered or accepted the recommendations.
