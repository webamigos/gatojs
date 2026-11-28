# ADR-35: The database, migration and first admin at `wa create` are optional (`--setup`)

**Status:** Accepted
**Date:** 2026-10-28
**Decided by:** Jakub (decision D10 of plan 2)

## Context

Starting Docker and migrations during `create` fails when another project occupies the Postgres or mailpit ports on the developer's machine (plan 2, D10).

## Decision

By default `wa create` writes `.env` with a random `BETTER_AUTH_SECRET` (permissions `0600`) and prints the next steps: `docker compose up -d`, `npx prisma migrate dev --name init`, `npm run admin:create` and `npm run dev`. With `--setup`, or after a confirmation in the question (asked without `--yes` when dependencies are installed), it runs `docker compose up -d --wait`, `npx prisma migrate dev --name init` and, if an address was given, `npm run admin:create -- --email <address>` (`runSetup` in `packages/gato-cli/src/commands/create.ts`). `--setup` together with `--no-install` is an error.

## Rejected alternatives

None recorded.

## Consequences

- Before `--setup` free the ports; without `--setup` you change them in `.env` before the first `docker compose up`.
- An error after the project is assembled (writing `.env`, `git init`, `npm install`, the setup steps) undoes nothing: the project directory stays.

## Enforcement

CLI gate: `packages/gato-cli/src/commands/__tests__/create.test.ts` (for example "without the setup flag it does not start the database, migration or admin:create", "setup without adminEmail skips admin:create") and `packages/gato-cli/src/__tests__/args.test.ts` (`--setup` with `--no-install`).

## Sources

- [Plan 2](../plans/2026-10-27-wa-kit-plan-2-cli.md), decision D10.
