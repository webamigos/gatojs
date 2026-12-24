# Localized invitation hint and process names in the key-limit test: plan

Source request: Patryk, follow-ups to sign-in and flaky tests. Base: `main` at `239c336`. Task mode: strict (`npm run task:mode`).

Integration branch: none.

## Checked against the code first

| Point                                                        | State on `239c336`                                                                                                                                                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Send the link again" ignores `result.error`                 | Already fixed by #656: `resendVerification` in `sign-in-form.tsx` shows an error toast on a refusal, with `en` and `pl` tests. The endpoint answers the same for an unknown, a verified and an unverified address. Skipped. |
| `invitationIdFromNext` and a locale prefix                   | Exists: `/en/accept-invitation/<id>` gives `null`. T1.                                                                                                                                                                      |
| Reused process names in `api-key-limits.integration.test.ts` | Exists. T2.                                                                                                                                                                                                                 |
| `expectRenderedAgain` in `tenant-guard.spec.ts`              | Already fixed by #656: every locator goes through `probe()`, scoped to `getByRole("main")`. Skipped.                                                                                                                        |

## T1. The invitation hint of a localized path

**Branch:** `fix/sign-in-and-flaky-tests` · Depends on: none · Status: done

Versions: `core` 0.90.0 → 0.90.1.

Signature, unchanged: `invitationIdFromNext(next: string): string | null` in `src/shared/lib/auth/magic-link-invitation-hint.ts`. The locales are `locales` from `@/i18n/config`; `nextDestination(value, fallback)` in `safe-next-path.ts` already splits a locale prefix and refuses addresses outside the app, so no second parser is written.

Behaviors, with `ID` = `55555555-5555-4555-8555-555555555555` and the project locales `pl`, `en`:

1. `/en/accept-invitation/ID` → `ID`; `/pl/accept-invitation/ID` → `ID`.
2. `/en/accept-invitation/ID_<43-character proof>` → `ID`.
3. `/EN/accept-invitation/ID` → `ID` (the same letter-case rule as `nextDestination`).
4. `/accept-invitation/ID` → `ID` (unchanged).
5. A locale the project does not have, `/de/accept-invitation/ID` → `null`. With project locales `de`, `pt-BR`: `/de/…` and `/pt-BR/…` → `ID`, `/en/…` → `null`.
6. Two prefixes, `/en/pl/accept-invitation/ID` and `/en/en/accept-invitation/ID` → `null`.
7. Outside the app → `null`: `https://evil.example/en/accept-invitation/ID`, `//evil.example/accept-invitation/ID`, `//en/accept-invitation/ID`, `/en//evil.example/accept-invitation/ID`, `/en//accept-invitation/ID`, `/\evil.example/accept-invitation/ID`, `/en\accept-invitation/ID`, `en/accept-invitation/ID`, `\en/accept-invitation/ID`, `xen/accept-invitation/ID`, `?en/accept-invitation/ID`.
8. `/en/accept-invitation/ID?x=1`, `/en/accept-invitation/ID/x`, `/en/refuse-invitation/ID`, `/english/accept-invitation/ID`, `/en`, `/en/`, `/`, `""` → `null`.
9. On real better-auth and Postgres: a sign-in link requested with `callbackURL` `/en/accept-invitation/<invitation id>` for the invited address stores that invitation as the hint, and verify joins that invitation's organization, not the one of the oldest invitation. For an invitation of another address it stores no hint.

Mutations to kill:

- the locale prefix is not removed;
- a fixed list of locales instead of the project's;
- any first segment is accepted as a locale;
- the prefix is removed more than once;
- the check for addresses outside the app is dropped.

## T2. Every case of the key-limit test gets its own processes

**Branch:** `fix/sign-in-and-flaky-tests` · Depends on: none · Status: done

Versions: `api-keys` 0.10.1 → 0.10.2.

`startProcess(name)` renames the `gatojs.*` symbols to `<name>:gatojs.*`, and the limiter lives on `globalThis` under that symbol. A name used again therefore returns the limiter of an earlier case, whose Redis client `afterEach` has closed. Test-only change in `src/features/api-keys/__tests__/api-key-limits.integration.test.ts`.

Behaviors:

1. No process name occurs in two cases.
2. "is counted by each process alone when Redis is stopped" runs on limiters that would reach Redis if it were up.
3. "answers 429 for the key of A and still 200 for the key of B" counts in Redis: the counter of key A is `"4"` and the counter of key B is `"1"`.

Mutations to kill, each surviving the old file and failing the new one:

- the Redis client ignores the stopped address and keeps reaching a live Redis (case 2);
- the Redis limiter uses one counter for every key (case 4).
