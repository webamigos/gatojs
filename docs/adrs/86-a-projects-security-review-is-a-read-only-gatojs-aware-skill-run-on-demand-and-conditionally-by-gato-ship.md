# ADR-86: A project's security review is a read-only, GatoJS-aware skill run on demand and conditionally by gato-ship

**Status:** Proposed
**Date:** 2026-12-06
**Decided by:** Patryk, written up by an agent (spec `docs/specs/2026-12-05-security-review.md`)

## Context

The owner asked whether the software-factory process has a security check, or a skill that checks security, after
someone sets up a project with `create-gato-app`. Verified state: automatic guards exist (the security CI workflows, the
runtime tenant-scope guard, architecture tests), but no step and no skill looks at security as a whole, and
`gato-code-review` covers only the invariants `npm run verify` cannot see. Generated projects are built largely by agents
(ADR-85), so the review has to be text any agent can follow, with no runner and no CLI release.

## Decision

- D1: one skill, `.agents/skills/gato-security-review/SKILL.md`, shipped with core through `.agents/skills/**`. A
  `gato doctor --security` check stays a later option with entry criteria.
- D2: the checklist has fourteen numbered sections ordered by sensitive area. Each item names the path or command it
  verifies, so it checks GatoJS's own contracts first and generic baseline items (XSS, SSRF) last. Raw queries are checked only on tenant-scoped models; the
  checklist is not a general SQL injection review. An item whose module is not installed is "not applicable", never a pass.
- D3: the report is a severity-ranked list in the chat (`critical`, `high`, `medium`, `low`, `info`) with `path:line`,
  a one-sentence scenario and a suggested fix in words. A `Not checked` list is separate from the passes. Never paste a
  working exploit; never echo a secret value.
- D4: `gato-code-review` gets only a pointer; the security skill points back to its sections 2 and 3 for the invariants.
- D5: `gato-ship` runs the skill as a conditional part of step 6 (no new numbered step), decided by the trigger list in
  the skill's "When to run" section. No match prints `security review: not triggered (no sensitive path or keyword)`.
  The review never blocks a pull request by itself; a human decides to merge.
- D7: the review applies in light and strict mode, is read-only, and runs no mutation testing.
- D11: scope is the diff against `origin/<base>` by default, the whole project when the request says so.

## Rejected alternatives

- CI-only scanners (CodeQL, semgrep): cost and noise in every generated project, and nothing GatoJS-specific.
- Claude Code's built-in `/security-review` only: works in one agent and is blind to tenant scope and service mode.
- A report file committed to the repository: findings in git history are a disclosure risk.
- A new numbered `gato-ship` step: renumbers steps that locked tests address by number, for no gain.
- A CLI check (`gato doctor --security`) first: needs a `gato-cli` release and a design pass; text is cheaper to start.

## Consequences

- Any agent that reads `.agents/skills` can run the review; the trigger list lives in one place.
- Findings are suggestions the reader verifies against the source; the skill reports, a human or a follow-up edits.
- A project without `dependabot.yml` is reminded to set an update routine.
- The text is pinned by tests, but whether an agent follows it is convention and review.

## Enforcement

- `src/__tests__/architecture/agent-security-review-skill.test.ts`: frontmatter, section order, step titles, cited
  paths and npm scripts exist, trigger literals, the read-only sentence, the report severities, English body, no client names.
- `src/__tests__/architecture/agent-security-review-ship-step.test.ts`: `gato-ship` step 6 runs the skill conditionally
  and keeps its numbering.
- `src/__tests__/architecture/agent-security-review-code-review-pointer.test.ts`: `gato-code-review` points to the skill.
- `src/__tests__/architecture/agent-security-review-router-row.test.ts`: `AGENTS.md` has the Task Router row.

## Sources

- Spec: `docs/specs/2026-12-05-security-review.md`.
- Plan: `docs/plans/2026-12-05-security-review.md`.
- Pull requests: #245, #248, #251, #253.

## Upstream defaults (better-auth 1.7.27)

Recorded because the skill must not assert them. The project pins `better-auth` `^1.7.27` and does not set `rateLimit`
or `advanced.*` cookie options in `src/shared/lib/auth/`; read in `node_modules/better-auth/dist` (2026-12-06):

- Rate limiting: `enabled` defaults to `isProduction` (off in development), 100 requests per 10 seconds, storage
  `memory` unless `secondaryStorage` is set. Special rules: `/sign-in*`, `/sign-up*`, `/change-password*`,
  `/change-email*` get 3 per 10 seconds; password-reset and verification-email requests get 3 per 60 seconds.
- Cookies: `httpOnly: true`, `sameSite: "lax"`, `path: "/"`, `secure` true when the base URL is `https` (or `advanced.useSecureCookies`).

Question for the owner: the default store is in-process memory, so with several app replicas each keeps its own
counters and the effective limit multiplies. Decide whether to set a shared store (Redis, `secondaryStorage`) for
multi-replica deploys. The skill text is unchanged here.

## Docs follow-ups (separate PRs per the milestone rule)

- `gatojs-docs`: `guides/security-review.mdx` and a line in `guides/ai-agents.mdx`.
- `gatojs-website`: roadmap mention, only after the core release is out.
