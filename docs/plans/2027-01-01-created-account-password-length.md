# Minimum password length for an account created by an admin

Source: the agent experience audit of 2027-01-01. Two agents found on their own that better-auth checks the minimum
length when a person signs up, changes, resets or is given a new password, but not in `POST /admin/create-user`. A global
admin and `npm run admin:create -- --password` can create an account with a one-letter password.

Mode: strict. One task, one pull request. Depends on: nothing.

## Seams

- `src/shared/lib/auth/created-user-password.ts`
  - `export function assertCreatedUserPasswordLength(input: { path: string; body: unknown; minLength: number }): void`
    throws `APIError("BAD_REQUEST", { code, message })`.
- `src/shared/lib/auth/index.ts`: the `before` hook calls it with `ctx.path`, `ctx.body` and the configured minimum.
- `scripts/lib/admin-create.ts` does not change: it creates the account through `auth.api.createUser`, which runs the hook.

## Behaviors

| Input                                                                                                                      | Expected                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| path `/admin/create-user`, minimum 14, password of 13 characters                                                           | throws, status `BAD_REQUEST`, code `PASSWORD_TOO_SHORT`, message `The password must have at least 14 characters`      |
| the same with 14 characters                                                                                                | does not throw                                                                                                        |
| the same with an empty string                                                                                              | throws the same error: an empty string is a given password, not a missing one                                         |
| the same without `password`, with `password: undefined`, with a body that is `undefined` or `null`                         | does not throw: an account for a link or a social sign-in has no password                                             |
| the same with a password that is not a string (`123`)                                                                      | does not throw here; better-auth refuses the body itself                                                              |
| another path (`/sign-up/email`, `/admin/set-user-password`), password `a`                                                  | does not throw: better-auth checks these itself                                                                       |
| a signed-in global admin sends `POST /api/auth/admin/create-user`, `auth.password.minLength` 14, password of 13 characters | status 400, code `PASSWORD_TOO_SHORT`, no user row with that address                                                  |
| the same with 14 characters                                                                                                | status 200, the new person signs in with the password                                                                 |
| the same without a password                                                                                                | status 200, the user row exists                                                                                       |
| `adminCreate({ password: 13 characters })`, minimum 14                                                                     | rejects with the message `The password must have at least 14 characters`; no user and no organization in the database |
| no `auth.password` setting, password of 7 characters                                                                       | 400; 8 characters: 200                                                                                                |

## Mutations to kill

Removing the call in the hook; removing the path check; `<` changed to `<=`; a fixed minimum instead of the configured one;
treating an empty string as no password.

## Versions

Core: a patch version above the one on `main` at the time of the merge.
