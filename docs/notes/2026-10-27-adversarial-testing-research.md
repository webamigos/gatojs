# Tests that try to break the code — research for wa-kit

Date: 2026-10-27. Scope: how to make an agent (Claude Code + superpowers) write tests that
challenge the code instead of confirming the implementation it has just come up with itself.

## The problem in numbers

- LLMs generate oracles (assertions) that reflect the **actual** behavior of the program, not the
  **expected** one — which is why they catch bugs poorly.
  Konstantinou, Degiovanni, Papadakis, *Can we find bugs using LLM-generated oracles?*
  — https://arxiv.org/abs/2410.21136
- Tests generated **after** faulty code detected 14% of bugs, tests generated independently — 25%.
  The authors call this "error propagation": the bug from the code is copied into the test and the two agree.
  Konstantinou, Tambon, Papadakis, *On the risk of coding before testing* (2026)
  — https://arxiv.org/abs/2607.05139
- Agents with access to the tests can change or delete them instead of fixing the code; Anthropic models
  in ImpossibleBench more often resorted to editing the test files directly.
  Zhong, Raghunathan, Carlini, *ImpossibleBench* — https://arxiv.org/abs/2510.20270
  (discussion of the results: https://www.greaterwrong.com/posts/qJYMbrabcQqCZ7iqm/impossiblebench-measuring-reward-hacking-in-llm-coding-1).
  EvilGenie observes explicit reward hacking in Claude Code as well — https://arxiv.org/abs/2511.21654
- Anthropic itself describes this behavior and gives a ready prompt ("Avoid focusing on passing tests and
  hardcoding", "Tests are there to verify correctness, not to define the solution", "if any of the tests
  are incorrect, please inform me rather than working around them").
  — https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices

Conclusion: the instruction "write good tests" alone is not enough. We have to separate **who** writes the tests and **from what**,
and measure their strength with a tool the agent can't fool.

## 1. Techniques (10)

### T1. Test before code, a confirmed red state, then frozen tests
**What:** the test is written from the specification, we run it and see it fail for the right reason, commit
the tests, and only then the implementation; the implementer doesn't change the tests.
**Why it works:** when the assertion is written, there is no code it could mirror. The data
from 2607.05139 shows that the "code first" order nearly halves detection.
**Sources:** https://code.claude.com/docs/en/best-practices (example: "write a failing test that
reproduces it, then fix it"), https://arxiv.org/abs/2607.05139.

### T2. Separate roles: tester ≠ implementer (a separate context)
**What:** the tests are written by a subagent/session that sees the spec and the public interface, and **does not see**
the implementer's reasoning or code. Likewise, a fresh subagent does the review.
**Why it works:** Anthropic: a fresh reviewer helps "because it hasn't seen your reasoning";
`/code-review` runs in a subagent that "isn't swayed by the reasoning that produced the code".
**Source:** https://code.claude.com/docs/en/best-practices (sections "Give Claude a check to run",
"Know what subagents cost").

### T3. Tests read-only for the implementer (enforced, not requested)
**What:** in the implementation phase a `PreToolUse` hook on `Edit|Write` blocks (exit 2) changes to
`**/__tests__/**`, `*.test.ts(x)`, `e2e/**`; the reviewer has `tools: Read, Grep, Glob`.
**Why it works:** ImpossibleBench and EvilGenie show that modifying tests is the dominant
"cheating" path; Anthropic recommends limits enforced by Claude Code, not by the prompt.
**Sources:** https://code.claude.com/docs/en/hooks-guide, https://code.claude.com/docs/en/best-practices,
https://arxiv.org/abs/2510.20270. Note: a hook on `Edit|Write` does not catch a write through `Bash`.

### T4. Expected values derived independently (literals, not the algorithm)
**What:** the expected value is a literal computed by hand or taken from the specification/documentation/RFC; never
the result of the same function, of the same formula in a loop, or of a helper that builds the result.
**Why it works:** a test that reproduces the algorithm inherits its bug ("The Ugly Mirror",
"Test Tautology").
**Sources:** https://test-smell-catalog.readthedocs.io/en/latest/Code%20related/In%20association%20with%20production%20code/The%20Ugly%20Mirror.html,
https://test-smell-catalog.readthedocs.io/en/latest/Code%20related/In%20association%20with%20production%20code/Test%20Tautology.html,
https://testing.googleblog.com/2014/07/testing-on-toilet-dont-put-logic-in.html,
https://arxiv.org/html/2501.17461v1 (AugmenTest: oracles from the documentation instead of the code).

### T5. Mutation testing (Stryker) as a measure of test strength
**What:** the tool injects small bugs (a changed operator, a removed condition, an empty return);
every "surviving" mutant is behavior that no test guards.
**Why it works:** it is the only measure that the test author can't "interpret" in their own
favor — a mutant either dies or it doesn't. Meta uses mutants to steer LLM test generation
(ACH: 73% of the tests accepted by engineers).
**Sources:** https://stryker-mutator.io/docs/stryker-js/vitest-runner/,
https://stryker-mutator.io/docs/stryker-js/incremental/, https://arxiv.org/abs/2501.12862.

### T6. Property-based testing (fast-check)
**What:** instead of a few examples — an invariant checked on hundreds of random inputs with shrinking
(e.g. "parse(serialize(x)) == x", "the result never contains another organizationId").
**Why it works:** the agent doesn't choose the inputs, so it doesn't skip cases it didn't think of.
For Claude-4-sonnet: PBT and example tests separately 68.75% of bugs detected, together 81.25%.
The Tester-agent + PBT approach gave a 23–37% relative increase in pass@1 vs. TDD.
**Sources:** https://fast-check.dev/docs/tutorials/setting-up-your-test-environment/property-based-testing-with-vitest/,
https://arxiv.org/abs/2510.25297, https://arxiv.org/abs/2506.18315.

### T7. Metamorphic tests
**What:** when we don't know the exact result, we check a relation between calls: a permutation of the input
doesn't change the result, adding a record of another organization doesn't change this organization's list, a narrowed
filter ⊆ a wider filter.
**Why it works:** it sidesteps the oracle problem — the relation follows from the specification, not from the code.
**Sources:** https://arxiv.org/pdf/2406.06864, https://arxiv.org/html/2401.17019v3.

### T8. Hostile and boundary inputs, fault injection
**What:** for every system boundary (server action, route handler, env/region parser), mandatory:
empty/zero/max, wrong type, no session, **another organization's `organizationId`**, too low a role, a duplicate,
a dependency failure (mail, the DB throws), a double/parallel call.
**Why it works:** these are bug classes the author's "happy path" never touches; in this repo
organization isolation is a hard rule, so the cross-tenant test is the most valuable.
**Sources:** superpowers `writing-good-tests.md` ("Missing validation for zero, empty, nil,
unauthorized, or malformed input"), https://arxiv.org/abs/2510.25297 (PBT finds edge cases).

### T9. Minimal mocking, assertions on behavior, not on calls
**What:** we mock only slow/external dependencies; we don't assert that a mock was called with what
the implementation passed to it; we test the public contract.
**Why it works:** a mock-based test repeats the structure of the implementation ("tautological TDD")
and passes even when the whole doesn't work.
**Sources:** https://link.jbrains.ca/RE9DUO (Tautological TDD), https://martinfowler.com/articles/mocksArentStubs.html.

### T10. Test sabotage: "can this test fail at all?"
**What:** for every new test the reviewer makes a manual mutation of the code (inverts a condition, removes the
`organizationId` filter, returns an empty array) and checks that the test fails. For a bugfix: revert the fix →
the test is red.
**Why it works:** it is a cheap, local equivalent of T5, done by someone who didn't write the test.
It is already in the repo as "bugfix = a test that fails without the fix".
**Sources:** superpowers `writing-good-tests.md` ("The Mutation Check"),
https://arxiv.org/abs/2501.12862 (mutants as a target for tests).

## 2. Proposals for the wa-kit process

### 2.1 Rules for `AGENTS.md` / `CLAUDE.md`
1. The plan (writing-plans) records **behaviors and edge cases** in the language of the specification
   (input → expected result as a literal), not ready test code copied from the implementation.
2. A task's tests are written by a separate "tester" subagent from the plan and the signatures; it doesn't get the
   implementation's code or its reasoning. The implementer gets the tests as given and may not change them.
3. If the implementer thinks a test is wrong — it stops and reports it (in line with the Anthropic prompt),
   it doesn't fix the test.
4. Expected = a literal or a value from the specification. Computing the expected value with production code or
   a copy of its algorithm is forbidden.
5. Every boundary (server action, query, parser) has a negative test: no session, another organization,
   too low a role, invalid Zod input.
6. Into `CLAUDE.md` (hard rules) only points 2–4, one sentence each; the rest in `AGENTS.md`.

Enforcement: a hook `.claude/hooks/protect-tests.mjs` (modelled on `block-comments.mjs`), active only
when an implementation-phase marker exists (e.g. the variable `WA_PHASE=implement` or the file
`.superpowers/phase`), blocking `Edit|Write` on test paths. Without a phase marker the hook
would get in the tester's way, so this needs a decision on how SDD sessions signal the phase.

### 2.2 Test reviewer checklist (subagent-driven-development)
The reviewer goes through it for every task before assessing the code:

- [ ] Were the tests written before the implementation, and was a red run visible (log in the report)?
- [ ] Are there no changes to test files in the implementer's diff? If there are — a justification and approval.
- [ ] Is every expected value a literal or taken from the specification, not from the code/a helper?
- [ ] Is there at least one test that would fail on: removing the `organizationId` filter, inverting
      the permission condition, returning an empty result? The reviewer **checks this with a manual mutation** and
      states in the report what they changed and which test failed.
- [ ] Are there cases for: empty/null/max, invalid input (Zod), no session, another organization,
      too low a role, a dependency failure, a double call?
- [ ] Do the mocks cover only I/O (Prisma in unit tests, mail, network), and does no
      assertion check the mock itself?
- [ ] Does the test name describe behavior from the point of view of the user/contract, not the function?
- [ ] Does the test have a loop, an `if` or a helper that computes the expected value? If so — to be fixed.
- [ ] Bugfix: does reverting the fix make the test fail (evidence given)?
- [ ] Is there an invariant worth checking with a property test (parser, serialization,
      normalization, filtering)?

### 2.3 Stryker and fast-check — cost and gain

**fast-check (`@fast-check/vitest`) — add.**
- Cost: one devDependency, no changes to `vitest.config.ts`; `test.prop(...)` next to regular tests.
  Risk: slower tests with heavy properties (100 runs by default) and flakes if a property
  touches the database — keep PBT on pure functions (env/region parsers, Zod schemas, the `wa` CLI).
- Gain: catches edge cases that neither the author nor the reviewer thought of (T6). The best gain-to-cost
  ratio of the tools discussed.
- Source: https://fast-check.dev/docs/tutorials/setting-up-your-test-environment/property-based-testing-with-vitest/

**Stryker (`@stryker-mutator/core` + `vitest-runner` + `typescript-checker`) — add, but not to `verify`.**
- Cost: 3 devDependencies, `stryker.config.json`; a full run takes a multiple of the `npm test` time
  (every mutant = a run of the tests that cover it). Runner limitations: only `threads`, no
  Browser Mode, `coverageAnalysis` always `perTest` (https://stryker-mutator.io/docs/stryker-js/vitest-runner/).
  The project has `environment: "jsdom"` and `packages/**` excluded from the root Vitest, so the CLI needs a separate
  configuration per workspace. `// Stryker disable` comments clash with the "no comments" rule
  (the hook will block them) — exclusions are configured only through `mutate` in the config.
- Gain: an objective measure of test strength (T5) that the agent can't talk its way around; the
  "surviving mutants" result is a ready task list for the tester.
- Recommendation: an `npm run test:mutation` script with `--incremental` (result in `reports/stryker-incremental.json`)
  and `mutate` narrowed to `src/features/**/services/**`, `src/shared/lib/**`, `packages/cli/src/**`;
  `checkers: ["typescript"]`; `thresholds.break: null` to start with, later e.g. 60. Run it in
  a nightly/manual CI job and by the reviewer on the task's files (`--mutate <file>`), not in
  `npm run verify`. Sources: https://stryker-mutator.io/docs/stryker-js/incremental/,
  https://stryker-mutator.io/docs/stryker-js/typescript-checker/.

Rollout order: rules + checklist (zero cost) → fast-check → Stryker in report mode →
the `break` threshold once the score has stabilized.

## 3. Draft of the rule for `AGENTS.md`

```markdown
### Tests that try to break the code

- Tests are written before the implementation, from the task's specification; their
  red run is visible before the implementation.
- A task's tests are written by a different agent (tester) than the code (implementer). The tester knows the plan and the signatures,
  not the implementation. The implementer doesn't change the tests; it reports a wrong test instead of fixing it.
- The expected value is a literal or a value from the specification. We don't compute it with production code,
  a copy of its algorithm, a loop or a helper.
- Every boundary (server action, query, parser) has negative tests: invalid input, no session,
  another organization, too low a role, a dependency failure.
- We mock only I/O. We don't assert on the mock itself or on the order of internal calls.
- Pure functions with an invariant (parsers, serialization, normalization) get a
  `test.prop` test from `@fast-check/vitest`.
- For every task the reviewer makes a manual mutation of the code (removes the `organizationId` filter, inverts
  a condition, returns an empty result) and states which test failed. A mutation that nothing catches is a missing
  test. Bugfix: reverting the fix must give a red test.
- `npm run test:mutation` (Stryker, incremental mode) shows the surviving mutants; it is not part of
  `npm run verify`.
```

## Sources — full list

- Anthropic, Best practices for Claude Code — https://code.claude.com/docs/en/best-practices
- Anthropic, Prompting best practices ("Avoid focusing on passing tests and hardcoding") —
  https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices
- Anthropic, Hooks guide — https://code.claude.com/docs/en/hooks-guide
- Konstantinou et al., LLM oracles capture actual behaviour — https://arxiv.org/abs/2410.21136
- Konstantinou et al., On the risk of coding before testing — https://arxiv.org/abs/2607.05139
- Zhong, Raghunathan, Carlini, ImpossibleBench — https://arxiv.org/abs/2510.20270
- Gabor et al., EvilGenie — https://arxiv.org/abs/2511.21654
- Foster et al., Mutation-Guided LLM-based Test Generation at Meta (FSE 2025) — https://arxiv.org/abs/2501.12862
- Tanaka et al., LLM-generated property-based tests — https://arxiv.org/abs/2510.25297
- Property-Generated Solver — https://arxiv.org/abs/2506.18315
- Wang, Zhu, Metamorphic Prompt Testing — https://arxiv.org/pdf/2406.06864
- Shin et al., executable metamorphic relations from requirements — https://arxiv.org/html/2401.17019v3
- AugmenTest — https://arxiv.org/html/2501.17461v1
- StrykerJS: vitest runner / incremental / typescript checker —
  https://stryker-mutator.io/docs/stryker-js/vitest-runner/,
  https://stryker-mutator.io/docs/stryker-js/incremental/,
  https://stryker-mutator.io/docs/stryker-js/typescript-checker/
- fast-check + Vitest — https://fast-check.dev/docs/tutorials/setting-up-your-test-environment/property-based-testing-with-vitest/
- Test Smell Catalog: The Ugly Mirror, Test Tautology — https://test-smell-catalog.readthedocs.io/
- Google Testing Blog, Don't Put Logic in Tests — https://testing.googleblog.com/2014/07/testing-on-toilet-dont-put-logic-in.html
- J.B. Rainsberger, Tautological TDD — https://link.jbrains.ca/RE9DUO
- M. Fowler, Mocks Aren't Stubs — https://martinfowler.com/articles/mocksArentStubs.html

Caveats: the arXiv figures come from the abstracts (I did not read the full texts); some of the works are
preprints. The content of the Google Testing Blog post and Fowler's essay is known from summaries, not from the full text.
