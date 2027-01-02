# GatoJS

**Hand the work to AI agents. Keep production quality.**

GatoJS is an open-source Next.js starter kit (boilerplate) for business apps (internal tools, customer portals and replacements for old systems), built for development with AI coding agents such as Claude Code, Codex and Cursor. The risky half of a business app (sign-in, invitations, organizations, roles, data isolation and an admin panel) is already written and tested, and lands in your repository as plain code. Every project ships the process agents work inside: tests written before the code by a separate agent, tests the implementer cannot change, and gates nothing ships without.

Website: **[gatojs.com](https://gatojs.com)** · For AI assistants and agents: [gatojs.com/llms.txt](https://gatojs.com/llms.txt) (overview) and [docs.gatojs.com/llms-full.txt](https://docs.gatojs.com/llms-full.txt) (the full documentation in one file).

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](../LICENSE)
[![CI status on main](https://github.com/webamigos/gatojs/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/webamigos/gatojs/actions/workflows/ci.yml)
[![E2E status on main](https://github.com/webamigos/gatojs/actions/workflows/e2e.yml/badge.svg?branch=main)](https://github.com/webamigos/gatojs/actions/workflows/e2e.yml)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](../CONTRIBUTING.md)
[![Built with TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6.svg?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Built with Next.js 16](https://img.shields.io/badge/Next.js-16-555555.svg?logo=nextdotjs&logoColor=white&labelColor=000000)](https://nextjs.org)

[Documentation](https://docs.gatojs.com) ·
[Components](https://ui.gatojs.com) ·
[Quick start](#-quick-start) ·
[Example apps](https://github.com/webamigos/gatojs-examples) ·
[How agents work](#-how-agents-work-in-gatojs) ·
[What's in the core](#-whats-in-the-core) ·
[Modules](#-modules) ·
[Screenshots](#-screenshots) ·
[Roadmap](#-roadmap) ·
[Contributing](../CONTRIBUTING.md) ·
[Security](../SECURITY.md)

```bash
npx create-gato-app@latest acme-crm --setup
cd acme-crm && npm run dev
```

Needs Node.js 22.12+ (or 24, 26) and Docker, or your own PostgreSQL. On Windows, use WSL2. Full documentation: **[docs.gatojs.com](https://docs.gatojs.com)**.

> **Work in progress.** GatoJS is the open-source release of the kit Web Amigos builds client apps on. Breaking changes can land before 1.0.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../docs/images/readme/requests-dark.webp">
  <img src="../docs/images/readme/requests-light.webp" width="100%" alt="The Requests page of a GatoJS app: numbered requests with the statuses Draft, Submitted, Approved and Cancelled, and an open Change status menu with Approve and Cancel request">
</picture>

<sub>An example feature built on GatoJS: requests with automatic numbers, statuses and approvals, using the `workflows` and `numbering` modules. More in [Screenshots](#-screenshots).</sub>

Built and maintained by **[Web Amigos](https://webamigos.pl/en?utm_source=github&utm_medium=readme&utm_campaign=gatojs)**.

---

## 🧩 The problem

AI coding agents write code fast. Trusting what they write is the hard part. Ask an agent for accounts, teams and permissions and it writes them again, slightly differently every time. The expensive mistakes in a business app are the quiet ones: one missing filter and a customer sees another customer's data. And a green test suite proves little when the same agent wrote the code and the tests.

The usual answers both hurt. A boilerplate gives you code once and leaves you alone with it. A framework package keeps the code in `node_modules`, where changing how something works means config flags, overrides or a fork, and an upgrade you did not write can break your app.

## 💡 Why GatoJS

**A process agents cannot shortcut.** You write the spec, a separate agent writes the tests first, the implementer works with the tests locked, and `npm run verify` decides what ships. The same workflow built GatoJS, and it ships with every project.

**A foundation agents build on, not around.** Sign-in, organizations, roles and isolation are written, tested and guarded at runtime, so your agents start at the feature the client pays for instead of re-inventing the part where mistakes cost the most.

**Copied into your repo, not installed from npm.** A small CLI copies the core and the modules you choose into a fresh repository. It's plain Next.js, Prisma and TypeScript, next to your own code, where your agents can read every line they build on. A fix that would help everyone goes back to GatoJS as a pull request.

|                              | A framework package                 | GatoJS                                                                                                                                                                 |
| ---------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Changing how something works | Config options, overrides or a fork | Extension points in your own files (`src/gato.config.ts`, slots, events, command hooks, component handles); `gato eject <file> --reason "<why>"` only as a last resort |
| Reading the source           | Somewhere in `node_modules`         | In your editor, next to your code                                                                                                                                      |
| What breaks your app         | An upgrade you didn't write         | A change you made and can see in git                                                                                                                                   |
| Getting upstream fixes       | `npm update`                        | You pull them in deliberately                                                                                                                                          |

**Organization isolation is enforced, not hoped for.** Every record belongs to an organization. Queries go through the organization context, a runtime guard rejects a query on organization data without an organization filter, and an isolation test on a real database proves that one organization never sees another's data.

**Roles the server enforces.** The menu and the page guard use the same access check, so what people see is exactly what they can open. Every server action checks permissions itself.

**Safe support access.** Your team gets superadmin accounts that client admins can't touch. Sign in as a user to reproduce a bug, with a stated reason, a time limit and a server-side record, while changes to credentials and access stay blocked; in a client's organization, every change to their data asks for confirmation first.

**Tests that try to break the code.** A separate agent writes the tests before the code exists, expected values come from the spec, and mutation testing flips conditions in the new code. A surviving mutant in a security-critical file blocks the change.

## 🤖 How agents work in GatoJS

Delegating to an agent is easy; trusting what comes back is the hard part. Every project ships the task workflow as the `gato-task` skill:

1. **You** write the spec: what the feature does, which rules it touches, and the expected results as literals. The `gato-spec` and `gato-plan` skills turn an idea into a spec and a phased plan.
2. **A test writer** writes the tests first. It is a separate agent, and expected values come from the spec, never from the code under test.
3. **An implementer** writes the code. A hook locks the test files, so the only way to green is working code, not a weaker test.
4. **A test reviewer** checks the tests. In strict mode it also runs mutation testing on the changed files, and a surviving mutant in a critical file blocks the task.
5. **The gates**: `npm run verify` (lint, types, tests, a production build and a check that no GatoJS file changed without an eject), then the `gato-code-review` checklist. Nothing ships until both pass.

The `gato-ship` skill takes one plan task through these steps to a pull request, and never merges it.

Projects run in light mode by default: tests first and locked, without a mutation run per task. Add `Task mode: strict` to `AGENTS.project.md` for the full workflow; `npm run task:mode` prints the mode in use. The GatoJS repository itself always runs strict.

`AGENTS.md` and `CLAUDE.md` explain the architecture and the hard rules, such as filtering every query by organization, and `AGENTS.project.md` holds your project's own rules, which GatoJS updates never touch. Project skills in `.agents/skills/` cover specs, plans, the task workflow, shipping a task, extension points, code review, security review, UI screenshots, new modules and dependency upgrades; Codex and Cursor read them directly, and Claude Code gets them through generated links in `.claude/skills/`. The hooks that lock tests and protect GatoJS files are Claude Code hooks; other agents run the test writer and the reviewer as separate sessions and follow the same rules, and `npm run task:guard` catches a changed test file in any agent. Architecture tests keep the instructions honest: every command and path they cite has to exist.

## 📦 What's in the core

- **Sign-in and invitations:** email and password, magic links, social sign-in, two-factor codes, password reset and invitations, built on better-auth. Public sign-up stays off until you turn it on.
- **Organizations:** one flag switches between an app for a single company and an app for many organizations, such as branches, group companies or customers, with an organization switcher. The data model stays the same.
- **Roles:** `user`, `admin` and `superadmin` across the app; `owner`, `admin` and `member` inside an organization, plus your own organization roles with the permissions you choose.
- **Archive instead of delete:** give a model the archive columns, and its archived records are left out of lists, counts and search until somebody restores them. People can be asked for a reason.
- **User management:** admins invite, suspend and restore accounts, send a password reset link and sign a user out everywhere.
- **Any languages:** a new project starts in English, and `npx gato locales en,pl,de` adds more through next-intl, with each feature's translations next to its code. English and Polish are ready; other languages start as English copies to translate.
- **Email that works locally:** one mail API for the core and every module (`sendEmail`, `defineEmail`), queued through `jobs` when it is installed, with branding and template overrides. SMTP, Amazon SES, Resend or your own transport in production, mailpit on your machine, so invitations and resets are testable without a real inbox.
- **Your own wording without a fork:** override GatoJS messages and email copy per locale in `src/gato.messages.ts`, with typed keys, so a typo fails the type check.
- **A dev console:** a development-only panel (`Alt+Shift+G`) with commands and their steps, events, permission checks, SQL with N+1 hints, tenant-scope refusals, requests, mail, calls to external services and logs. A production build strips it.
- **Production basics:** environment checked at startup, native UUID ids, JSON logs on stdout or OpenTelemetry with secrets redacted, security headers, a health check endpoint and a Dockerfile.
- **Tests:** Vitest for units, Playwright end to end, integration tests on real PostgreSQL, Stryker mutation testing.

## 🧱 Modules

Add them when a project needs them, remove them when it doesn't. A module only adds files: it never edits core code, because the core learns about it through a generated registry. Each module brings its own database models, screens, translations and tests.

| Module          | What it does                                                                                                                                                                                 | Status       |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `audit-logs`    | Who changed what, and when, in each organization: a ready audit log page plus one call to record events from your own code                                                                   | Ready        |
| `api-keys`      | Organization API keys with scopes, stored as hashes; your endpoints declare the scopes they need and get the organization from the key                                                       | Ready        |
| `storage`       | Object storage for your own code on local disk or S3-compatible storage, with keys scoped to an organization                                                                                 | Experimental |
| `uploads`       | Organization files with public and private files and image resizing, built on `storage`                                                                                                      | Ready        |
| `encryption`    | Per-organization encryption of sensitive fields (AES-256-GCM, one data key per organization under a master key)                                                                              | Ready        |
| `legal`         | Public terms and privacy pages from your own content, and a cookie banner that appears only when you declare optional cookies                                                                | Ready        |
| `jobs`          | Background jobs and schedules on BullMQ and Redis: an outbox, a worker image, a dashboard and an admin page                                                                                  | Ready        |
| `webhooks`      | Signed webhooks: each organization chooses which events your app sends to its own addresses, with repeated attempts and a delivery log                                                       | Experimental |
| `mail-resend`   | Sends mail through Resend                                                                                                                                                                    | Ready        |
| `mail-ses`      | Sends mail through Amazon SES                                                                                                                                                                | Ready        |
| `numbering`     | Document numbers such as `REQ/12/01/2027` in your format, without duplicates when many people save at once, with monthly, yearly or fiscal-year periods                                      | Experimental |
| `workflows`     | Statuses of a record with rules in code: who may make each change, from which status and with what reason, plus a badge, an action menu and a history                                        | Experimental |
| `charts`        | A number with its change against the period before and a small trend line, rankings with bars, and helpers for days and periods, with colors checked for color blindness                     | Experimental |
| `feature-flags` | Turn a part of your app on for one organization or for all, and stop it at once, without a deployment. The first part: flags in code and the saved values; the admin page comes next         | Experimental |
| `list-export`   | Export of a list to Excel and CSV with the filters and the order from the screen, only with a permission. The first part: the definitions and the files; the button comes next               | Experimental |
| `share-links`   | A public address of one record for a person without an account, with an end, that can be closed at once. The first part: making a link and the check behind it; the list of links comes next | Experimental |
| `contacts`      | Companies your people work with: a list, a page, an archive and a person who looks after each one. The first part; people, groups and the history of contact come next                       | Experimental |
| `catalog`       | Products with variants, units and tax rates, which other modules take with a code, a name and a tax rate. The first part; price lists, costs and margins come next                           | Experimental |
| `quotes`        | Quotes for companies from your contacts, with products, discounts, tax and a period of validity. The first part: drafts; approval, sending and the answer of the customer come next          | Experimental |
| `inquiries`     | Inquiries from a public form, for people without an account, with checks against robots. The first part: forms and their settings; the list of inquiries and mails come next                 | Experimental |
| `mcp`           | AI apps such as Claude and ChatGPT read data for a signed-in person through read-only tools of your modules, with OAuth sign-in                                                              | Experimental |

In a project, after `npm install`:

```bash
npx gato add uploads jobs   # one or more modules
```

## 📸 Screenshots

The app, with example data:

<table>
  <tr>
    <td colspan="2">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../docs/images/readme/organization-switcher-dark.webp">
        <img src="../docs/images/readme/organization-switcher-light.webp" width="100%" alt="The organization switcher open over the requests of Globex, with Acme, Globex, Initech and Create organization in the list">
      </picture>
      <br><sub><b>Organizations.</b> One account, several organizations. Globex has its own requests and its own numbers, and never sees those of Acme.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../docs/images/readme/members-dark.webp">
        <img src="../docs/images/readme/members-light.webp" width="100%" alt="The Members page: an invitation form, one pending invitation and seven members with the roles Owner, Admin, Approver and Member">
      </picture>
      <br><sub><b>Members and roles.</b> Invitations, built-in roles and your own, such as Approver.</sub>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../docs/images/readme/request-history-dark.webp">
        <img src="../docs/images/readme/request-history-light.webp" width="100%" alt="A cancelled request with its history: created, submitted, approved and cancelled, each with the date and the person, and the reason for the cancellation">
      </picture>
      <br><sub><b>Status history.</b> Who changed a status, when and why.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../docs/images/readme/audit-log-dark.webp">
        <img src="../docs/images/readme/audit-log-light.webp" width="100%" alt="The Audit log page: filters above a list of changes with the date, action, entity and person; one entry has a Service mode badge">
      </picture>
      <br><sub><b>Audit log.</b> Changes in the organization, including what your support team did.</sub>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="../docs/images/readme/service-mode-dark.webp">
        <img src="../docs/images/readme/service-mode-light.webp" width="100%" alt="The Users page under a Service mode: Acme banner, with global roles, organization roles and account actions">
      </picture>
      <br><sub><b>Service mode.</b> Your support team works in a client's organization under a visible banner, and confirms every change.</sub>
    </td>
  </tr>
</table>

### The dev console

The dev console shows what a request did while you build. A failed `users.invite` command with its steps and error code:

![The dev console under the Users page, Commands tab: a failed users.invite command with the error code users.invite-email-exists and the timing of each step](../docs/images/readme/dev-console-commands.webp)

One request with every SQL query, the organization context and the command it ran:

![The dev console Requests tab: a POST request expanded into its SQL queries, the context step and the users.invite command](../docs/images/readme/dev-console-requests.webp)

Every access check with its reason, here in dark mode:

![The dev console Permissions tab in dark mode: requireModuleAccess and can checks, each marked allowed, with the reason Global administrator](../docs/images/readme/dev-console-permissions-dark.webp)

## 🚀 Quick start

```bash
npx create-gato-app@latest acme-crm   # asks for modules, languages, the database, mail and the first admin
cd acme-crm && npm run dev            # http://localhost:3000
```

The wizard checks your Node version, generates the secrets in `.env`, gives the project its own Docker Compose name, moves busy ports to free ones, starts PostgreSQL and mailpit, runs the first migration, creates the first admin and makes the first commit. `--yes` accepts the defaults, `--skip-docker` and `--skip-install` leave those steps to you (the wizard prints what is left). The full guide is in the [quickstart](https://docs.gatojs.com/quickstart); every flag is in the [CLI reference](https://docs.gatojs.com/cli/overview).

In a project, `npx gato` adds and removes modules (`npx gato add uploads`), writes the first files of a feature (`npx gato new feature requests`), adds languages, and pulls in a newer GatoJS release with `npx gato update latest`, keeping your local changes.

### Example apps

Want to look around first? **[gatojs-examples](https://github.com/webamigos/gatojs-examples)** has complete apps with demo data and accounts:

- `minimal`: GatoJS with no modules, for one company.
- `customer-portal`: a company shares documents with its customers, and each customer sees only their own. Three languages, uploads, API keys and webhooks.
- `requests`: purchase requests with numbers, approvals and history.
- `ai-assistant`: articles that an AI app such as Claude Code can search over MCP.
- `python-backend`: a feature whose data lives in a separate FastAPI service.

```bash
git clone https://github.com/webamigos/gatojs-examples.git
cd gatojs-examples && npm start customer-portal
```

## 🧰 Built on tools you already know

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui · Prisma 7 · PostgreSQL · better-auth · next-intl · Vitest · Playwright · Stryker · OpenTelemetry · Docker

## 🧭 Roadmap

- Tools for AI apps that change data, in the `mcp` module
- Encryption keys in a cloud KMS and key rotation
- Terms acceptance at sign-up for the `legal` module
- A two-factor code after a magic link or social sign-in, planned for after 1.0

The full list, with what shipped recently, is on the [roadmap page](https://docs.gatojs.com/roadmap).

## 📚 Documentation

- Rules for contributors and agents: [`AGENTS.md`](../AGENTS.md), [`CLAUDE.md`](../CLAUDE.md)
- Documentation: **[docs.gatojs.com](https://docs.gatojs.com)**: quickstart, concepts, guides, modules, deployment and the CLI reference
- Components: **[ui.gatojs.com](https://ui.gatojs.com)**: every UI component with its states, live
- For AI assistants and agents: [gatojs.com/llms.txt](https://gatojs.com/llms.txt) and [docs.gatojs.com/llms-full.txt](https://docs.gatojs.com/llms-full.txt)
- Guides for contributors: [docs.gatojs.com/contributing/overview](https://docs.gatojs.com/contributing/overview)
- Decisions: [`docs/adrs/`](../docs/adrs/README.md) (ADR-01 to ADR-52 are the former decision log D01–D52); gotchas: [`docs/lessons.md`](../docs/lessons.md)

## 🤝 Contributing

To work on GatoJS itself, clone the repository, run `npm ci` and start the whole local stack with one command:

```bash
npm run dev:local
```

It starts Postgres and Mailpit (plus Redis when `jobs` is installed) in its own Compose project on free ports, applies the schema and starts the app, and prints the URLs (the app is at `http://localhost:3000`, or on the next free port when 3000 is busy). Prerequisites and the rest of the flow are in [`CONTRIBUTING.md`](../CONTRIBUTING.md). Projects created with `create-gato-app` keep using `npm run dev`.

Issues and pull requests are welcome. Read [`CONTRIBUTING.md`](../CONTRIBUTING.md) and the [Code of Conduct](../CODE_OF_CONDUCT.md) first. Security issues go through [`SECURITY.md`](../SECURITY.md), never a public issue.

## 📄 License

[Apache License 2.0](../LICENSE).

## ℹ️ About

GatoJS is built by **[Web Amigos](https://webamigos.pl/en?utm_source=github&utm_medium=readme&utm_campaign=gatojs&utm_content=about)**. It is the kit our own client projects start from, published so others can start from it too.
