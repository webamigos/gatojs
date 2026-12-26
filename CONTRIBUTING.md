# Contributing to GatoJS

Thanks for your interest. GatoJS is a Next.js starter kit: a working application (core plus optional modules) whose code is copied into each new project. Changes here reach every project built from GatoJS, so the bar is correctness first.

> GatoJS is moving from an internal starter kit to an open-source project. Parts of the documentation are still in Polish and are being translated; English is the language for all new content.

## Run it locally

1. Prerequisites: Node per `.nvmrc`, Docker running.
2. `npm ci` (`postinstall` links skills and runs `prisma generate`).
3. `npm run dev:local` creates `.env`, starts the stack in its own Compose project on free ports, applies the schema, and starts the app (plus the worker when `jobs` is installed). If `npm run dev` finds no database, it prints a hint to use `dev:local`.
4. In a second terminal: `npm run admin:create -- --email you@example.com --role superadmin` (the password is printed once).
5. Open the URLs the command prints: the app, Mailpit UI and, with `jobs`, the jobs admin.
6. `npm run dev:local -- --down` stops the containers (data kept); `npm run dev:local -- --reset` also deletes the local data after confirmation (`--yes` skips the question): it empties `postgres`, `redis`, `minio` and `uploads` in `volumes/`. It stops without deleting when `volumes` or one of these folders is a symbolic link, or when another running container uses them (for example one started with plain `docker compose up -d`).

The getting-started guide is https://docs.gatojs.com/quickstart.

## Before you start

- Questions and early ideas go to [Discussions](https://github.com/webamigos/gatojs/discussions); a design worth an ADR starts in the RFC and architecture category.
- For anything larger than a small fix, open an issue first so we can agree on the approach.
- Read [`AGENTS.md`](AGENTS.md) and [`CLAUDE.md`](CLAUDE.md). They are the rules for humans and AI agents alike: data access through `getOrgContext()` and an `organizationId` filter, the service mode contract, no code comments except `// WHY:`, no edits to generated files.
- GatoJS-only rules (the CLI, manifests, releases) are in [`gato/CLAUDE.md`](gato/CLAUDE.md). New decisions are ADRs in [`docs/adrs/`](docs/adrs/README.md) (ADR-01 to ADR-52 are the former decision log); known gotchas are in [`docs/lessons.md`](docs/lessons.md).

## Pull requests

- Target `main`. Keep a pull request to one concern.
- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) with a lowercase subject (`feat(core): …`, `fix(uploads): …`). Husky runs lint-staged and commitlint.
- Run `npm run verify` before you open the pull request. For changes in `packages/gato-cli`, also `npm run verify --prefix packages/gato-cli`; for `packages/create-gato-app`, `npm run verify --prefix packages/create-gato-app`.
- Add tests for every behaviour you change. A bug fix comes with a test that fails without the fix. Expected values are literals or come from a spec, never from the code under test.
- A project runs only a part of the GatoJS tests. Name a test `<name>.project.test.ts` (or `.project.integration.test.ts`) when its result depends on what a project writes, such as its modules, jobs or configuration: then it always runs there.
- Data access, auth, organizations and roles are covered by a mutation gate (`npm run test:mutation:task -- <files>`, `npm run test:mutation:gate`). Surviving mutants need a test or a justified `allowed` entry, which a maintainer approves. To tighten the gate in small steps, run `npx tsx scripts/gato/ratchet.ts` (skill `.agents/skills/gato-ratchet/SKILL.md`).
- Changes to GatoJS files bump the owning module's `version` in `gato/modules/<module>.json`, followed by `npx gato state sync`.

## Code review

You do not need CodeRabbit ([ADR-55](docs/adrs/55-code-review-does-not-depend-on-coderabbit.md)). Review your own change against [`.agents/skills/gato-code-review/SKILL.md`](.agents/skills/gato-code-review/SKILL.md), the checklist of what `npm run verify` cannot check (organization scoping, service mode, generated files, tests, i18n), and tick the PR template. In Claude Code, Codex and Cursor the same checklist runs as the `gato-code-review` skill. If CodeRabbit is installed on the repository it comments on your pull request; treat its comments like any reviewer's. A pull request merges on the required checks and a maintainer's approval. CodeRabbit does not review pull requests automatically; if you want its review, comment `@coderabbitai review` on your PR.

## Reporting bugs and security issues

- Bugs and feature requests: GitHub issues, using the templates.
- Security vulnerabilities: never in a public issue. See [`SECURITY.md`](SECURITY.md).

## Code of conduct

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](LICENSE).
