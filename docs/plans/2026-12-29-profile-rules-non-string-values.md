# Profile rules refuse a value that is not a string: plan

Source: a property test of `normalizeProviderProfile` failed in CI (seed `-288210887`, counterexample `{"length":{"toString":0}}`). Base: `main` at `9fe2525fd` (`core` 0.112.1), then `9ac83629b` (0.113.0) merged in. Task mode: strict. One task, one PR. Version: `core` 0.113.1, after #726 (0.113.0) is merged.

## Verified current state

- zod 4.6.7 runs `.min()` and `.max()` on every value that has a `length`, also when `z.string()` already refused its type. For `{"length":{"toString":0}}` (valid JSON) the comparison throws `TypeError: Cannot convert object to primitive value`, so `safeParse` throws. `z.string({ abort: true })` does not help.
- `userNameSchema` and `userImageSchema` (`src/shared/lib/auth/user-profile-rules.ts`) are built that way. Reached by: `profileProblems` (the better-auth database hooks in `profile-rules-plugin.ts` and `user-profile-prisma-extension.ts`), `safeImage` in `provider-profile.ts`, the account, sign-up and invite form schemas, and the people import (`scripts/lib/admin-import-users-file.ts`).
- Social sign-in itself is not affected: `profileImage` in `social-providers.ts` passes on only a string, and `cleanName` checks the type of the name. The effect elsewhere is an error instead of a refusal: a `TypeError` out of the better-auth hook and the people import, a generic failure from the account and invite commands (`runWithErrorHandling` catches it). No value passes the rules because of it.

## Decision

Check the type first and run the other rules only on a string: `z.string().pipe(<today's rules>)`. zod does not run the second schema after an issue in the first. This fixes every user of the two schemas in one file. Rejected: a `typeof` check in `safeImage` and `profileProblems`, which leaves the form schemas as they are.

The people import (`scripts/lib/admin-import-users-file.ts`) has the same fault in two places of its own: `email` (`z.email().max()`) and `users` (`z.array().min()`). Both get the same shape: the type first, today's rules piped behind it, all messages unchanged (added on the owner's request, 2026-12-29).

Out of scope: other `z.string().max()` schemas of the app.

## Files

- `src/shared/lib/auth/user-profile-rules.ts`: `userNameSchema`, `userImageSchema` (same exports, same parsed types). The schema class changes from `ZodString` to `ZodPipe`: string methods such as `.max()` can no longer be chained on the exported schemas, and `z.toJSONSchema(…, { io: "input" })` gives only `{"type":"string"}` without the limits. Nothing in the repository does either.
- `scripts/lib/admin-import-users-file.ts`: the `email` field of `rowSchema` and `users` of `fileSchema`; `checkPeopleFile` keeps its signature.

## Behaviors

`bad` is `{ length: { toString: 0 } }`.

1. `userNameSchema.safeParse(bad)` does not throw; `success` is `false` with exactly one issue, code `invalid_type`. The same for `userImageSchema`.
2. `profileProblems({ name: bad })` → `["INVALID_NAME"]`; `profileProblems({ image: bad })` → `["INVALID_IMAGE"]`; both → `["INVALID_NAME", "INVALID_IMAGE"]`.
3. `normalizeProviderProfile({ name: "Ada", email: "ada@example.com", image: bad })` → `{ name: "Ada", image: null }`.
4. `profileProblems({ name: value, image: value })` never throws for any value that is not a string, `null` or `undefined`, and gives `["INVALID_NAME", "INVALID_IMAGE"]` (property).
5. Unchanged: `userImageSchema` accepts `null`; `userNameSchema.parse("  Ada  ")` → `"Ada"`; a name of 101 characters and an image address of 2049 characters are refused, one of 100 and 2048 accepted.
6. `checkPeopleFile` with one otherwise valid row whose `email` is `bad` → no throw, `people: []`, `problems: [{ row: 1, field: "email", message: "must be an email address" }]`. The same single problem for `email: { length: 255 }`.
7. `checkPeopleFile({ source: "old-app", users: bad }, …)` → no throw, `people: []`, `problems: [{ row: 0, field: "users", message: "must be a list of people" }]`. The same single problem for `users: { length: 0 }`. An empty list still gives `must have at least one person`.
8. Unchanged: a text of 255 characters or more that is also no email address gives both problems, `must be an email address` and `is longer than 254 characters`, in that order; a missing `email` gives only `must be an email address`.

## Mutations to kill

- The outer `z.string()` or the `pipe` removed → Behaviors 1 and 2 fail.
- `.nullable()` removed → Behavior 5 fails.
- The type check in front of `email` or `users` removed → Behaviors 6 and 7 fail.
- The email limit or the lower-casing removed → the existing import tests or Behavior 8 fail.
- Any rule of the inner schema removed → the existing tests of the rules fail, except `.min(1)`: `hasVisibleCharacter` refuses an empty name too, so only the issue list differs.

## Gates

`npm run verify`, Stryker on `user-profile-rules.ts` and `admin-import-users-file.ts`, the mutation gate, `gato-code-review`.
