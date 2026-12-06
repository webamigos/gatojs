# GatoJS

**Hand the work to AI agents. Keep production quality.**

GatoJS is an open-source Next.js foundation for building multi-tenant business applications with AI coding agents. The risky half of a business app (sign-in, invitations, organizations, roles, data isolation and an admin panel) is already written and tested, and lands in your repository as plain code. Every project ships the process agents work inside: tests written before the code by a separate agent, tests the implementer cannot change, and gates nothing ships without.

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](../LICENSE)
[![CI status on main](https://github.com/webamigos/gatojs/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/webamigos/gatojs/actions/workflows/ci.yml)
[![E2E status on main](https://github.com/webamigos/gatojs/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/webamigos/gatojs/actions/workflows/e2e.yml)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](../CONTRIBUTING.md)
[![Built with TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Built with Next.js 16](https://img.shields.io/badge/Next.js-16-555555.svg?logo=nextdotjs&logoColor=white&labelColor=000000)](https://nextjs.org)

[Documentation](https://docs.gatojs.com) ·
[Quick start](#-quick-start) ·
[How agents work](#-how-agents-work-in-gatojs) ·
[What's in the core](#-whats-in-the-core) ·
[Modules](#-modules) ·
[Roadmap](#-roadmap) ·
[Contributing](../CONTRIBUTING.md) ·
[Security](../SECURITY.md)

```bash
npx create-gato-app@latest acme-crm --setup
cd acme-crm && npm run dev
```

Needs Node.js 22.12+ (or 24) and Docker. Full documentation: **[docs.gatojs.com](https://docs.gatojs.com)**.

> **Work in progress.** GatoJS is the open-source release of the kit Web Amigos builds client apps on (working name `wa-kit`). Breaking changes can land before 1.0.

Built and maintained by **[Web Amigos](https://webamigos.pl/en?utm_source=github&utm_medium=readme&utm_campaign=gatojs)**.

---

## 🧩 The problem

AI coding agents write code fast. Trusting what they write is the hard part. Ask an agent for accounts, teams and permissions and it writes them again, slightly differently every time. The expensive mistakes in a business app are the quiet ones: one missing filter and a customer sees another customer's data. And a green test suite proves little when the same agent wrote the code and the tests.

The usual answers both hurt. A SaaS boilerplate gives you code once and leaves you alone with it. A framework package keeps the code in `node_modules`, where changing how something works means config flags, overrides or a fork, and an upgrade you did not write can break your app.

## 💡 Why GatoJS

**A process agents cannot shortcut.** You write the spec, a separate agent writes the tests first, the implementer works with the tests locked, and `npm run verify` decides what ships. The same workflow built GatoJS, and it ships with every project.

**A foundation agents build on, not around.** Sign-in, organizations, roles and isolation are written, tested and guarded at runtime, so your agents start at the feature the client pays for instead of re-inventing the part where mistakes cost the most.

**Copied into your repo, not installed from npm.** A small CLI copies the core and the modules you choose into a fresh repository. It's plain Next.js, Prisma and TypeScript, next to your own code, where your agents can read every line they build on. A fix that would help everyone goes back to the kit as a pull request.

| | A framework package | GatoJS |
| --- | --- | --- |
| Changing how something works | Config options, overrides or a fork | Edit the file |
| Reading the source | Somewhere in `node_modules` | In your editor, next to your code |
| What breaks your app | An upgrade you didn't write | A change you made and can see in git |
| Getting upstream fixes | `npm update` | You pull them in deliberately |

**Organization isolation is enforced, not hoped for.** Every record belongs to an organization. Queries go through the organization context, a runtime guard rejects a query on organization data without an organization filter, and an isolation test on a real database proves that one organization never sees another's data.

**Roles the server enforces.** The menu and the page guard use the same access check, so what people see is exactly what they can open. Every server action checks permissions itself.

**Safe support access.** Your team gets superadmin accounts that client admins can't touch. Sign in as a user to reproduce a bug; in a client's organization, every change to their data asks for confirmation first.

**Tests that try to break the code.** A separate agent writes the tests before the code exists, expected values come from the spec, and mutation testing flips conditions in the new code. A surviving mutant in a security-critical file blocks the change.

## 🤖 How agents work in GatoJS

Delegating to an agent is easy; trusting what comes back is the hard part. Every project ships the task workflow as the `gato-task` skill:

1. **You** write the spec: what the feature does, which rules it touches, and the expected results as literals.
2. **A test writer** writes the tests first. It is a separate agent, and expected values come from the spec, never from the code under test.
3. **An implementer** writes the code. A hook locks the test files, so the only way to green is working code, not a weaker test.
4. **A test reviewer** checks the tests. In strict mode it also runs mutation testing on the changed files, and a surviving mutant in a critical file blocks the task.
5. **The gates**: `npm run verify` (lint, types, tests, a production build and a check that no GatoJS file changed without an eject), then the `gato-code-review` checklist. Nothing ships until both pass.

Projects run in light mode by default: tests first and locked, without a mutation run per task. Add `Task mode: strict` to `AGENTS.project.md` for the full workflow; `npm run task:mode` prints the mode in use. The GatoJS repository itself always runs strict.

`AGENTS.md` and `CLAUDE.md` explain the architecture and the hard rules, such as filtering every query by organization, and `AGENTS.project.md` holds your project's own rules, which GatoJS updates never touch. Project skills in `.agents/skills/` cover the task workflow, extension points, code review, new modules and dependency upgrades; Codex and Cursor read them directly, and Claude Code gets them through generated links in `.claude/skills/`. The hooks that lock tests and protect GatoJS files are Claude Code hooks; other agents run the test writer and the reviewer as separate sessions and follow the same rules. Architecture tests keep the instructions honest: every command and path they cite has to exist.

## 📦 What's in the core

- **Sign-in and invitations:** email and password, password reset and invitations, built on better-auth. Public sign-up stays off until you turn it on.
- **Organizations:** one flag switches between an app for a single company and a multi-tenant SaaS with an organization switcher. The data model stays the same.
- **Roles:** `user`, `admin` and `superadmin` across the app; `owner`, `admin` and `member` inside an organization.
- **Two languages from day one:** English and Polish through next-intl, with each feature's translations next to its code.
- **Email that works locally:** SMTP or Resend in production, mailpit on your machine, so invitations and resets are testable without a real inbox.
- **Production basics:** environment checked at startup, OpenTelemetry logs, security headers, a health check endpoint, a Dockerfile and a Railway config.
- **Tests:** Vitest for units, Playwright end to end, integration tests on real PostgreSQL, Stryker mutation testing.

## 🧱 Modules

Add them when a project needs them, remove them when it doesn't. A module only adds files: it never edits core code, because the core learns about it through a generated registry. Each module brings its own database models, screens, translations and tests.

| Module | What it does | Status |
| --- | --- | --- |
| `audit-logs` | Who changed what, and when, in each organization: a ready audit log page plus one call to record events from your own code | Ready |
| `api-keys` | Organization API keys with scopes, stored as hashes; your endpoints declare the scopes they need and get the organization from the key | Ready |
| `uploads` | Organization files on local disk or S3-compatible storage, with public and private files | Ready |
| `encryption` | Per-organization encryption of sensitive fields (AES-256-GCM, one data key per organization under a master key) | Ready |
| `legal` | Public terms and privacy pages from your own content, and a cookie banner that appears only when you declare optional cookies | Ready |
| `jobs` | Background jobs and schedules on BullMQ and Redis: an outbox, a worker image, a dashboard and an admin page | Ready |
| MCP | Expose your app to AI assistants over MCP with OAuth, built on better-auth 1.7 | Planned |

```bash
npx gato add uploads
```

## 📸 Screenshots

Coming soon.

## 🚀 Quick start

```bash
npx create-gato-app@latest acme-crm   # asks for modules, languages, file storage and the first admin
cd acme-crm && npm run dev            # http://localhost:3000
```

The wizard checks your Node version, generates the secrets in `.env`, gives the project its own Docker Compose name, checks that the ports are free, starts PostgreSQL and mailpit, runs the first migration, creates the first admin and makes the first commit. `--yes` accepts the defaults, `--skip-docker` and `--skip-install` leave those steps to you (the wizard prints what is left). The full guide is in the [quickstart](https://docs.gatojs.com/quickstart); every flag is in the [CLI reference](https://docs.gatojs.com/cli/overview).

In a project, `npx gato` adds and removes modules (`gato add uploads`), regenerates the registry and pulls in a newer GatoJS release with `gato update`, keeping your local changes.

## 🧰 Built on tools you already know

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui · Prisma 7 · PostgreSQL · better-auth · next-intl · Vitest · Playwright · Stryker · OpenTelemetry · Docker

## 🧭 Roadmap

- Software factory: `gato-spec` and `gato-plan` skills that take an idea to a spec and a phased plan in `docs/specs` and `docs/plans`
- Software factory: a test lock that works in every agent, not only through Claude Code hooks
- Software factory: a `gato-ship` skill that takes one plan task through the workflow, the gates and the review to a pull request, and never merges it
- The MCP module
- Encryption keys in a cloud KMS and key rotation

## 📚 Documentation

- Rules for contributors and agents: [`AGENTS.md`](../AGENTS.md), [`CLAUDE.md`](../CLAUDE.md)
- Documentation: **[docs.gatojs.com](https://docs.gatojs.com)**: quickstart, concepts, guides, modules, deployment and the CLI reference
- Guides for contributors: [docs.gatojs.com/contributing/overview](https://docs.gatojs.com/contributing/overview)
- Decisions: [`docs/adrs/`](../docs/adrs/README.md) (ADR-01 to ADR-52 are the former decision log D01–D52); gotchas: [`docs/lessons.md`](../docs/lessons.md)

## 🤝 Contributing

To work on GatoJS itself, clone the repository, run `npm ci` and start the whole local stack with one command:

```bash
npm run dev:local
```

It starts Postgres and Mailpit (plus Redis when `jobs` is installed) in its own Compose project on free ports, applies the schema and starts the app, and prints the URLs (the app is at `http://localhost:3000`). Prerequisites and the rest of the flow are in [`CONTRIBUTING.md`](../CONTRIBUTING.md). Projects created with `create-gato-app` keep using `npm run dev`.

Issues and pull requests are welcome. Read [`CONTRIBUTING.md`](../CONTRIBUTING.md) and the [Code of Conduct](../CODE_OF_CONDUCT.md) first. Security issues go through [`SECURITY.md`](../SECURITY.md), never a public issue.

## 📄 License

[Apache License 2.0](../LICENSE).

## ℹ️ About

GatoJS is built by **[Web Amigos](https://webamigos.pl/en?utm_source=github&utm_medium=readme&utm_campaign=gatojs&utm_content=about)**. It is the kit our own client projects start from, published so others can start from it too.
