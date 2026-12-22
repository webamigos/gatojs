# Magic link: per-IP limit for opening a link

Why: better-auth limits `/sign-in/magic-link` (asking) and `/magic-link/verify` (opening) to 5 per 60 s per IP. People in one office share an IP, so the sixth person who opens a link in a minute gets raw JSON with status 429 in the browser.

Decision (owner, 2026-12-22): asking stays at 5 per 60 s per IP, opening gets 30 per 60 s per IP; above it the browser returns to the sign-in page with a readable message.

## Seams

- `src/shared/lib/auth/magic-link-paths.ts` keeps the paths; `AUTH_RATE_LIMIT_RULES` in `src/shared/lib/auth/rate-limit-config.ts` gains `"/magic-link/verify": { window: 60, max: 30 }` (custom rules win over plugin rules in better-auth's limiter).
- `src/shared/lib/auth/magic-link-rate-limited.ts` (new): `export function magicLinkRateLimitRedirect(input: { request: Request; response: Response; appUrl: string }): Response | null`. For a GET of `/api/auth/magic-link/verify` answered with 429 it returns a 302 to the request's `errorCallbackURL` when it has the app's origin, else to `/sign-in?method=magic-link`, with `error=RATE_LIMITED` set, `Cache-Control: no-store`, and the `Retry-After`/`X-Retry-After` values kept when present. Otherwise `null`. It reuses the same-origin logic of `magic-link-verify-error.ts` (exported, not copied). The token never appears in the location.
- `src/app/api/auth/[...all]/route.ts`: GET returns the redirect when there is one, else the response as it is. The limiter answers before better-auth's hooks and `onResponse`, so the route is the only place that sees its 429.
- `src/features/auth/lib/magic-link-error.ts`: `RATE_LIMITED: "auth.error-magic-link-rate-limited"` (the text exists in en and pl).

## Behaviors

1. 30 GETs of the verify path from one IP within 60 s -> none is limited; the 31st -> 302 to `/en/sign-in?method=magic-link&error=RATE_LIMITED` for `errorCallbackURL=/en/sign-in?method=magic-link`.
2. The limited request does not consume the token: after the window the same link signs in.
3. 5 POSTs to `/sign-in/magic-link` pass, the 6th -> 429 JSON as today (no redirect).
4. `errorCallbackURL=https://evil.example/x` or none, limited -> 302 to `<APP_URL>/sign-in?method=magic-link&error=RATE_LIMITED`.
5. The 31st request from another IP is not limited (its own counter).
6. A 429 on any other auth GET, or a POST -> unchanged response.
7. The sign-in page with `method=magic-link&error=RATE_LIMITED` shows "Too many attempts. Wait a minute and try again." (en) and the pl text.
8. A verify request that is not limited (a wrong token) redirects as today.
9. Magic link turned off -> the verify path answers as today.

## Mutations to kill

- 30 -> any other value or the rule removed -> behavior 1.
- The rule also applied to the request path -> behavior 3.
- The origin check removed -> behavior 4.
- Any 429 redirected -> behaviors 3, 6.

## Docs

- Spec `docs/specs/2026-12-19-magic-link-sign-in.md` D6.6 and ADR-107: the new limits and why.
