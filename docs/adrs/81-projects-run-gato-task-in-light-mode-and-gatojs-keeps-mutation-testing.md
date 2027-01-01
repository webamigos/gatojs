# ADR-81: Projects run `gato-task` in light mode; GatoJS keeps mutation testing

**Status:** Accepted
**Date:** 2026-12-02
**Decided by:** Patryk, written up by an agent (spec `docs/specs/2026-12-02-gato-task-modes.md`)

## Context

Projects inherit the GatoJS task workflow: a plan with Behaviours and Mutations to kill, `test-writer` before the
code, locked tests, an implementer, `test-reviewer` with Stryker and the critical-file mutation gate. In the GatoJS
repository this is worth its cost: the code ships into every project. In a project it is not. During the `gato`
rename Stryker took from 20 minutes to 5 hours per task, needed scoped configs by hand and false-positive workarounds,
and most of what the gate protects in a project is GatoJS code that is already mutation-tested before a release and
hash-protected in the project.

## Decision

- The GatoJS repository runs `gato-task` in **strict** mode: the workflow stays as it is, with mutation testing and the
  critical-file gate.
- A project runs in **light** mode by default: plan with Behaviours, tests first by `test-writer`, locked tests,
  implementer, `npm run verify`, code review. No Stryker step per task.
- A project may opt in to strict mode. Stryker stays available in every project, on demand and in a manual or
  scheduled CI workflow, and a plan may still name Mutations to kill for the project's own security code.
- In a project, `mutation-gate.json` lists only the project's own critical files (none by default).
- Where Stryker stays, it mutates changed lines with a related-tests config by default.

## Consequences

- A task in a project costs one agent run less and no mutation run; feedback comes from `npm run verify`.
- The protection against tests that restate the code stays in both modes (a separate `test-writer`, literals, locked
  tests); the mutation check of that protection becomes opt-in in projects.
- `CLAUDE.md`, `AGENTS.md`, the `gato-task` skill, the `test-reviewer` agent and the testing docs describe both modes.
- The mode switch mechanism is decided in the implementation plan (spec section 6).

## Update 2027-01-01

In light mode mutation tests run only when a person asks for them. A plan that names "Mutations to kill" no longer starts
them: agents added the section on their own, and in 3 of 15 measured tasks the run took 13 to 19 minutes, longer than the
task itself.
