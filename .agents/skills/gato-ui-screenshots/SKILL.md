---
name: gato-ui-screenshots
description: Screenshot the UI a change adds or alters (light and dark, desktop and mobile), look at every image for layout problems and attach the images to the pull request. Use after a diff that touches UI, before a human reviews the look. Triggers - "screenshots for the PR", "take screenshots of the new UI", "visual check", "check how it looks", "dark mode check", "zrób screeny do PR", "zrób zrzuty ekranu", "sprawdź wygląd", "sprawdź jak wygląda".
---

# Screenshots of new UI for a pull request

Two jobs: a visual check by you (the agent) and evidence for the human who judges the final look. Read the images yourself before posting; posting unreviewed images is not allowed.

## Rules

- Never push to a branch other than `ui-screenshots`. Never force-push. Never merge.
- Use your own database and a free port. Postgres on ports 5466-5471 only; never touch 5432-5434, 6379 or 9000. Remove what you started when you finish.
- No credentials in the repo or in the PR. Pass the account through environment variables (`SHOT_EMAIL`, `SHOT_PASSWORD`) generated for this run; never write a `user:password@host` literal anywhere (secret scanners flag it); build the connection string in an environment variable.
- Screenshots may show seeded data only. Never capture a real customer's data.

## Steps

1. **Pick the screens.** Read the diff (`git diff origin/<base>...HEAD`). List every page and state the change adds or alters: components under `src/features/*/components/`, `src/components/ui/`, `src/app/**/page.tsx`, i18n files, `globals.css`. A state is a dialog open, an empty list, a filled list, a validation error, a disabled button. When no UI changed, stop and say so.
2. **Start the stack.**
   - Postgres: a throwaway container on a free port from 5466-5471 with a unique name (for example `docker run -d --name gato-shots-<pr> -e POSTGRES_PASSWORD=<generated> -p 5467:5432 postgres:17-alpine`), or any local server on that port. Create a database.
   - Environment: `DATABASE_URL`, `BETTER_AUTH_SECRET` (32+ characters), `APP_URL=http://localhost:<port>`, `API_KEY_PEPPER`, `ENCRYPTION_MASTER_KEY` (64 hex), `EMAIL_FROM`, `MAIL_PROVIDER=console`, `STORAGE_PROVIDER=local`, `TARGET_ENV=local`. When the `jobs` module is installed `REDIS_URL` is required; point it at an unused port, not at 6379. Compare with `e2e/env.ts` (`appEnv`) and `.env.example`.
   - Schema: `npx prisma migrate deploy` when `prisma/migrations` has migrations, else `npx prisma db push` (the same rule as `e2e/global-setup.ts`). In a project without migrations create the first one instead of the push: `npx prisma migrate dev --name init` on the new, empty database.
   - Account: `npx tsx scripts/admin-create.ts --email <email> --password <password> --name Admin --yes`, as `e2e/global-setup.ts` does. Seed the data the changed screens need through the app or Prisma in the agent's own database.
   - App: `npx next dev -p <port>` (fast) or `npm run build` plus `node .next/standalone/server.js` when the change depends on production behaviour. The capture script hides the Next.js dev badge.
   - The capture script waits for `load`, fonts and 500 ms, not `networkidle`: the dev console keeps an SSE connection open, so the network never goes idle.
3. **Write the spec.** A JSON file outside the repo (scratchpad):
   ```json
   {
     "shots": [
       { "name": "sign-in", "url": "/sign-in", "anonymous": true },
       { "name": "users-list", "url": "/users" },
       {
         "name": "users-invite-dialog",
         "url": "/users",
         "actions": [
           { "type": "click", "selector": "button:has-text('Invite')" },
           { "type": "waitFor", "selector": "[role=dialog]" }
         ]
       }
     ]
   }
   ```
   `name` is lowercase kebab-case. Shots are logged in unless `anonymous` is true. Action types: `click`, `fill` (with `value`), `press` (with `value`), `hover`, `waitFor`, `wait` (with `ms`). `fullPage` defaults to true. Screenshots are taken in English by default. The app's default locale is `pl` with `localePrefix: "as-needed"`, so Polish lives at `/users` and English at `/en/users`: write every `url` with the `/en` prefix (`/en/sign-in`, `/en/users`). Read `AGENTS.project.md` first: a line such as `Screenshot locale: pl` sets another language; for `pl` drop the prefix, for any other locale use `/<locale>/...`, and set `SHOT_LOCALE` to the same value (default `en`, it only sets the browser language).
4. **Capture.**
   ```bash
   SHOT_BASE_URL=http://localhost:<port> SHOT_EMAIL=<email> SHOT_PASSWORD=<password> \
     node .agents/skills/gato-ui-screenshots/scripts/capture.mjs <spec.json> <out-dir>
   ```
   It writes `<name>-<desktop|mobile>-<light|dark>.png` for 1440x900 and 390x844, in both themes (dark is the `dark` class on `<html>` plus `prefers-color-scheme`). Playwright is a devDependency; run `npx playwright install chromium` once when the browser is missing.
5. **Look at every image.** Read each PNG with the Read tool. Check and write down, per image:
   - horizontal overflow, clipped or overlapping text, elements cut at the viewport edge (mobile first);
   - raw i18n keys on screen (`feature.title`, `errors.x`), `undefined`, `[object Object]`, untranslated strings in the wrong language;
   - dark mode: unreadable text, white boxes, borders that vanish, hard-coded colours;
   - unstyled or misaligned elements, missing icons, empty states without a message, layout shifts between light and dark;
   - the intended state is actually visible (the dialog is open, the error is shown).
     Fix real problems in the code, rerun verify, capture again. Repeat at most twice; list what remains.
6. **Publish.** Open the PR first (the comment needs its number), then:
   ```bash
   .agents/skills/gato-ui-screenshots/scripts/publish.sh <pr-number> <out-dir>
   ```
   It appends a commit to the orphan branch `ui-screenshots` under `pr-<n>/` (created on first use; a plain push, never forced, and only fast-forward; unchanged images make no commit and the comment is still refreshed), then creates or edits the single PR comment that starts with `<!-- gato-ui-screenshots -->`. Images are linked as `https://raw.githubusercontent.com/<owner>/<repo>/<commit-sha>/pr-<n>/<file>.png`, pinned to the commit sha, so later commits never change what the comment shows. A rerun after more changes adds a new commit and rewrites the comment with the new sha. A push rejected as non-fast-forward means someone pushed meanwhile: run it again (it fetches first); never force.
7. **Report.** In the PR description or a reply: the list of screens and states, the problems found and fixed, the problems left, and that a human judges the final look.
8. **Clean up.** Stop the app, stop and remove the Postgres container (`docker rm -f gato-shots-<pr>`), delete the output directory.

## Cleanup of the branch

`ui-screenshots` is not part of any release and holds only PNGs. After the PR is merged the folder `pr-<n>/` may be deleted by a normal commit on `ui-screenshots` (a human or an agent; no history rewrite, no force-push). Deleting it breaks the links in the old comment, which is fine after the merge.

## Limits

- GitHub has no API for uploading images to comments; the orphan branch is the workaround, and it works only in repositories where `raw.githubusercontent.com` can be read by the reviewers (a private repository shows broken images to anyone who is not signed in to a browser session with access; open the images through the repository then).
- The script checks nothing by itself: the visual check in step 5 is yours.
