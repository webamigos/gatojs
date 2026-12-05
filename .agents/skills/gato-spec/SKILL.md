---
name: gato-spec
description: Turn a feature idea into a written spec for a GatoJS project - goals, non-goals, a verified current state, decisions with alternatives and a recommendation, open questions. Use before planning a feature. Triggers - "write a spec", "spec this feature", "design this feature", "napisz spec", "napisz specyfikację", "zaprojektuj funkcję".
---

# A spec for a feature

A spec turns an idea into decisions before any plan or code exists. The next step is the `gato-plan` skill (`.agents/skills/gato-plan/SKILL.md`).

## Output

Write `docs/specs/YYYY-MM-DD-<slug>.md` (today's date, a short English slug) from `.agents/skills/gato-spec/template.md`. Create `docs/specs/` when it is missing. Specs are committed documents: never put them under the git-ignored state directory. The documents are English unless the project says otherwise; `locales` in the project's state file are the app's languages, not the documents'.

## Steps

1. **Brief.** Restate the idea in a few lines and ask only what you cannot find in the repository.
2. **Read the code.** Read `AGENTS.md`, `AGENTS.project.md` when it exists, the modules and files the idea touches.
3. **Validate the current state.** Fill the "Current state" table: every claim is `verified` (you read the file or ran the command), `assumed` (not checked yet) or `wrong` (checked and false, with the correction). An `assumed` row must become `verified` or an open question before the spec is done.
4. **Decide.** Every decision lists the alternatives and a recommendation with the reason.
5. **Ask.** Every open question carries a recommendation, so the owner can answer "yes".
6. **Messages.** Messages visible to users of the feature are i18n keys with `pl` and `en` text from the start (`src/features/<x>/i18n/{pl,en}.json`), never literals in code. Say so in the spec's decisions.
7. **Hand over.** Report the path and the open questions. Do not start the plan until the owner answered them or accepted the recommendations.
