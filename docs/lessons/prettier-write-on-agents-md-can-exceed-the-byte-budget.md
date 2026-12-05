---
title: '`prettier --write` on `AGENTS.md` re-pads its tables and can push the file over the 31,744-byte budget; check the size after formatting'
areas: ['process', 'testing']
topics: ['prettier', 'agents-md', 'budget', 'lint-staged']
---

# `prettier --write` on `AGENTS.md` re-pads its tables and can push the file over the 31,744-byte budget; check the size after formatting

**In short**: Prettier pads every Markdown table row to the widest cell. Adding one long row to the `AGENTS.md` Task Router widens the column for all rows, and the file grows by far more than the new text. `agent-instructions-fit-the-budget.test.ts` then fails against `AGENT_INSTRUCTIONS_MAX_BYTES` (31,744 bytes).

**Context**: 2026-12-04 and 2026-12-05, factory T1 and T6, when the Task Router gained rows for the spec, plan and ship skills.

**Problem**: The edit looks small, `npm test` passes before the commit, and the lint-staged run (or a manual `prettier --write`) re-pads the table so the committed file is over budget.

**Rule**:

- After editing `AGENTS.md`, run `npx prettier --write AGENTS.md` and then `wc -c AGENTS.md` before committing.
- Keep new table cells short; move detail into the skill or a docs page and link it.
- Do not raise the budget to fit a row.

**Applies to**: `AGENTS.md`, `CLAUDE.md` and any generated project instruction file under the same budget test.
