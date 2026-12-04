# Accepting an invitation is a POST, and "Sign in" returns to it (DEV-624)

ClickUp DEV-624 (R40, R13 of the 2026-10-27 discrepancy notes). Strict mode (ADR-81). All text in code and tests is
English; user-facing command messages follow the existing Polish literals of `users.invite`-style commands and the i18n
keys get both `pl` and `en` text. Branch `fix/accept-invitation-post`.

**Problems.** (R40) `src/app/[locale]/accept-invitation/[id]/page.tsx` accepts the invitation while rendering a GET
(`auth.api.acceptInvitation` in the server component): a state change on GET, triggered by any link, prefetch or crawler of
a signed-in invitee's browser (low risk: better-auth requires the signed-in account's e-mail to match the invitation).
(R13) the page's "Sign in" link goes to `/sign-in` and the sign-in form always goes to `/dashboard`, so the invitee never
returns to the invitation after signing in.

**Versions:** `core` patch (`gato/modules/core.json`, `kit/modules/core.json`, `.gato/state.json` like commit 347b18f9,
then `npm run gato -- state sync && npm run gato -- generate`); update version literals in locked tests afterwards.
Files that ship to projects must not cite optional-module paths or `npm run` scripts that projects may lack.

## Seams (fixed paths and signatures so tests can be written first)

- `src/shared/lib/auth/safe-next-path.ts` (pure, no imports):
  `export const DEFAULT_NEXT_PATH = "/dashboard"` and
  `export function safeNextPath(value: unknown, fallback: string = DEFAULT_NEXT_PATH): string`.
  A value is accepted only when it is a string of at most 512 characters that starts with a single `/`, does not start
  with `//` or `/\`, contains no backslash and no control character (code points below 0x20 or 0x7f), and, parsed with
  `new URL(value, "http://localhost")`, keeps the origin `http://localhost`. Anything else (non-string, empty, a scheme,
  protocol-relative, too long) returns `fallback`.
- `src/features/organizations/contracts/organization-invitation.schemas.ts`:
  `acceptInvitationSchema = z.object({ invitationId: z.string().min(1).max(128) })` and its inferred type.
- `src/features/organizations/services/commands/accept-invitation-command.ts` (`"use server"`):
  `acceptInvitationCommand(input: unknown): Promise<OperationResult<{ organizationId: string }>>`. Order: parse with the
  schema (invalid → `{ success: false, error: "Nieprawidłowe zaproszenie" }`); read the session with
  `auth.api.getSession({ headers: await headers() })` (no user → `{ success: false, error: "Zaloguj się, aby przyjąć
  zaproszenie" }`); `auth.api.acceptInvitation({ headers, body: { invitationId } })` (a throw → log at `warn` with the
  invitation id, no membership, `{ success: false, error: "Nie udało się przyjąć zaproszenia" }`); then
  `auth.api.setActiveOrganization({ headers, body: { organizationId } })` where `organizationId` comes from the accept
  result (a throw here is logged at `error` and does NOT fail the command); success
  `{ success: true, data: { organizationId } }`. The invitee may have no active organization, so the command does not use
  `getOrgContext()`; it touches no Prisma model itself (better-auth does), so the server-entrypoints guard and the
  service-mode rule do not apply: say so in a one-line `// WHY:` at the top of the file.
- `src/features/organizations/components/accept-invitation-button.tsx` (client): props `{ invitationId: string }`; a
  button (label key `organizations.accept-submit`) that calls the command once per click (disabled while pending), shows the
  returned error text inline (`role="alert"`), and on success navigates with the locale-aware `useRouter().push("/dashboard")`
  from `@/i18n/routing`.
- `src/app/[locale]/accept-invitation/[id]/page.tsx`: renders only. Signed out: the card with two links: sign in
  `{ pathname: "/sign-in", query: { next: "/accept-invitation/" + encodeURIComponent(id) } }` and the existing sign-up link
  with `invitationId`. Signed in: the card with the invitation text (keys `organizations.accept-title`,
  `accept-confirm-description`) and `<AcceptInvitationButton invitationId={id} />`. The page never calls
  `auth.api.acceptInvitation` and never sets the active organization; the old error card (`accept-error-*`) is removed.
- `src/app/[locale]/(auth)/sign-in/page.tsx`: reads `searchParams` (`next?: string | string[]`; an array uses its first
  entry) and passes `next` to `SignInForm`.
- `src/features/auth/components/sign-in-form.tsx`: prop `next?: string`; after a successful sign-in
  `router.push(safeNextPath(next))`; the form's other behavior stays as is.
- i18n (`src/features/organizations/i18n/{pl,en}.json` or where the `organizations` namespace lives): new keys
  `accept-confirm-description`, `accept-submit`, `accept-submitting`; keep `accept-title`, `accept-description`,
  `accept-sign-in`, `accept-sign-up`; remove only the keys that become unused (`accept-error-title`, `accept-error-generic`,
  `accept-back-to-app`) if nothing else uses them (grep first).

## Behaviors

1. `safeNextPath` accepts: `"/accept-invitation/abc"` → same; `"/dashboard?tab=1"` → same; `"/a/b#c"` → same; `"/%2F%2Fevil"`
   → same (a path, not a host). Rejects (→ `"/dashboard"`): `"//evil.example"`, `"/\\evil.example"`, `"\\\\evil.example"`,
   `"https://evil.example/x"`, `"javascript:alert(1)"`, `"data:text/html,x"`, `""`, `"dashboard"`, `undefined`, `null`, `42`,
   `["/a"]`, `"/ok\nx"`, `"/ok\u0000"`, `"/" + "a".repeat(512)` (513 characters); `"/" + "a".repeat(511)` (512) accepted;
   a custom fallback `"/home"` is returned for a rejected value. Property (`test.prop`): for any string input the result is
   the fallback or a string starting with `/` but not `//` and without a backslash; idempotent.
2. `acceptInvitationCommand`: `{}`, `{ invitationId: "" }`, `{ invitationId: 5 }`, `{ invitationId: "x".repeat(129) }` →
   invalid message, no auth call; no session → sign-in message, `acceptInvitation` never called; session +
   `{ invitationId: "inv-1" }` → `acceptInvitation` called once with `{ headers, body: { invitationId: "inv-1" } }`, then
   `setActiveOrganization` once with `{ headers, body: { organizationId: "org-1" } }`, result
   `{ success: true, data: { organizationId: "org-1" } }`; `acceptInvitation` rejects → failure message, `setActiveOrganization`
   not called, one `warn` log carrying the invitation id; `setActiveOrganization` rejects → still
   `{ success: true, data: { organizationId: "org-1" } }` and one `error` log.
3. Page, signed out: renders the card; the sign-in link's href is `/sign-in?next=%2Faccept-invitation%2Finv-1` (the router
   `Link` adds the locale prefix) and the sign-up link keeps `invitationId=inv-1`; `acceptInvitation` is never called. An id with
   special characters (`"a/b?c"`) is encoded in `next`.
4. Page, signed in: renders the confirmation text and the button, does NOT call `auth.api.acceptInvitation` or
   `setActiveOrganization` while rendering (spies), whatever the id.
5. `AcceptInvitationButton`: one click → the command called once with `{ invitationId: "inv-1" }` and `router.push` called once
   with `"/dashboard"`; while the command is pending the button is disabled and a second click does not call it again; a failure
   result shows its error text with `role="alert"` and does not navigate; after a failure the button is enabled again.
6. `SignInForm`: with `next="/accept-invitation/inv-1"` a successful sign-in pushes `"/accept-invitation/inv-1"`; with
   `next="//evil.example"` or `next="https://evil.example"` it pushes `"/dashboard"`; without `next` it pushes `"/dashboard"`;
   a failed sign-in does not navigate (existing).
7. Sign-in page: `?next=/accept-invitation/inv-1` reaches the form as `next`; `?next=a&next=b` uses `"a"`; no query → `undefined`.
8. Integration (real better-auth, Postgres, two organizations A and B; `src/features/organizations/services/__tests__/`):
   the invitee with the invited e-mail accepts invitation A → member of A only, B untouched; a user with ANOTHER e-mail
   → failure, no membership; a second acceptance of the same invitation → failure, still one membership; an expired
   invitation → failure.

## Mutations to kill

`acceptInvitation` called while rendering the page (GET accepts again); the sign-in link without `next` or without encoding;
`safeNextPath` accepting `//`, `/\`, a scheme, a backslash or a control character, wrong length bound (off by one), wrong
fallback, not idempotent; the sign-in form ignoring `next`, or pushing the raw value; the command skipping input validation
or the session check; `setActiveOrganization` failure turning into a failed command (or its success being ignored); the
success result missing the organization id; the button allowing a double submit or navigating after a failure.

## Gates

`npm run verify`, `npm run test:integration` (invitation isolation test), strict mutation run on the changed files
(`src/shared/lib/auth/safe-next-path.ts`, the command and the contracts; the button and page logic where Stryker covers
them) with `npm run test:mutation:task -- <files> --concurrency 4`, `npm run test:mutation:gate`, `gato-code-review`. If
`src/shared/lib/auth/safe-next-path.ts` lands in a critical path, the gate stays OK without new entries or the entry is
proposed in the PR body only.
