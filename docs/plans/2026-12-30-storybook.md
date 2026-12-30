# Storybook of the GatoJS components: plan

Date: 2026-12-30 · Status: in progress · Branch `feat/storybook`

People should see the components before they create a project, and projects should not build the same component twice. A public Storybook shows them with live examples in both languages and both themes. The documentation links to it.

## Decided

| Decision                                                                                                                                                                               | By                    |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| Storybook in this repository, in its own package `apps/storybook`, never in a generated project                                                                                        | the owner, 2026-12-30 |
| Hosted on Cloudflare at `ui.gatojs.com`, as an assets-only Worker like the website                                                                                                     | the owner, 2026-12-30 |
| Secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are added by the owner, with a token of narrow scope. No secret in a pull request: only the build and `cf deploy --dry-run` | the owner, 2026-12-30 |

## Checked in the spike (local branch `spike/storybook`)

- Storybook 11.1.2 with `@storybook/nextjs-vite` works with Next 16.5, React 19.3, Vite 8 and Tailwind 4.
- It needs three things: Tailwind with the repository root as `base`, the alias `@` to `src`, and the fonts of `src/gato.fonts.ts`.
- Cost: 26 MB and about 70 more entries in the lockfile, install 9 s, build 7 s, 8.6 MB of static files.

## S1. The package

- `apps/storybook` with `.storybook/main.ts`, `preview.tsx` (locale `en` and `pl`, theme light and dark, `TimezoneProvider`, a fixed timezone) and its scripts `dev`, `build`, `typecheck`. Telemetry is off.
- Root scripts: `npm run storybook` and `npm run storybook:build`.
- Stories next to the package, in `apps/storybook/stories/`, never in `src/`: files in `src/` go to projects.
- `apps/storybook/**` in `gatoOnly` of `gato/gato.json`. A generated project has no trace of it: no folder, no script, no dependency in `package.json` or in the lockfile, no line in a Dockerfile.
- ESLint and the type check cover the stories.

### Behaviors

1. `create-gato-app` from this source: no `apps/storybook`, no script with `storybook`, no `storybook` in `package.json` and `package-lock.json`, no line about it in both Dockerfiles.
2. `gato update` of a project to this version changes none of these either.
3. Every file in `src/components/ui/` and `src/shared/components/fields/` that exports a component has a story, or an entry with a reason in a list of the test. A new component without a story fails the test and is named.
4. A story imports only from `@/`, `react`, `lucide-react` and Storybook. It has no data from a server.

## S2. The stories

- **UI:** button, badge, alert, alert dialog, avatar, card, checkbox, dialog, dropdown menu, error state, form, input, input group, label, password input, popover, radio group, select, separator, skeleton, sonner, switch, table, tabs, textarea, tooltip, command, calendar, combobox.
- **Fields:** searchable select (list and search on a server that is a function in the story), day, range of days.
- **Lists and pages:** data table with sorting and columns, pagination, page header, busy button, confirm dialog, archive buttons.
- **Sidebar:** with groups, narrow and wide.
- Each has the states that matter (disabled, with an error, long text). Made-up data in English; the texts of the components follow the chosen language.
- A first page: what this is, a link to the documentation, how to add a component to a project.

Behaviors: the accessibility check of Storybook (axe) finds no violation in any story, in light and dark. A real problem of a component is fixed in the component or written down with a reason.

## S3. Build and deploy

- Workflow `.github/workflows/storybook.yml`, in `gatoOnly`. It runs when the diff touches `apps/storybook/**`, `src/components/**`, `src/shared/components/**`, `src/app/globals.css`, `src/app/messages/**` or the lockfile.
- In a pull request: build, the accessibility check, `cf deploy --dry-run`. On `main`: also the deploy.
- Without the secrets the deploy step on `main` is skipped with a notice, so `main` stays green until the owner adds them.
- The Cloudflare CLI runs through `npx` with a fixed version, so nobody else installs it. The secrets are visible only to the two steps that need them.
- `cloudflare.config.ts` in the package: worker `gatojs-ui`, domain `ui.gatojs.com`.

## S4. Documentation

After the first deploy: a page "Components" in the documentation with links and two or three embedded stories, and a link in `.github/README.md`. The root `README.md` goes to projects, so it does not name it.

## Found on the way

- `gatoOnly` alone was not enough: the root scripts and the hoisted packages of the lockfile went to projects. The CLI now drops both by a general rule (gato-cli 0.54.1, create-gato-app 0.7.3).
- The accessibility check found real problems: white on the primary colour of the dark theme has 4.11:1, two texts in this colour have less than 4.5:1, and a table row with details has an attribute that a plain table does not support. They are accepted with a reason and wait for a task of their own, because a new colour is visible in every project.

## Gates

`npm run verify`, the assembled fixtures of `create`, Node 22, the look of every story in light and dark. No change of a module version, unless a component changes. Then the owner's word for the merge.
