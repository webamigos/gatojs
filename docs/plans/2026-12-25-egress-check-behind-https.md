# Plan: the sealed stack runs behind an https address

**Status:** ready. **Mode:** strict. **Branch:** the `mcp` pull request.

## Why

The egress check starts the self-hosted stack with every module on a network with no way out. It sets `APP_URL=http://app:3000`. With the `mcp` module the app starts only with an `https` origin or with `http` on `localhost`, so the app and the worker restart forever and the check fails. A real installation has an `https` address and a proxy that talks to the container over `http`. The check should look the same, and `mcp` must stay on in it, because the check proves that no module calls out.

## T1

**Files:** `gato/egress-check/src/run.mts`, `gato/egress-check/src/scenario.ts`.

- `.env.selfhost` gets `APP_URL=https://app.example.com`
- `ScenarioOptions` gets `publicUrl: string`, the address in `APP_URL`. `appUrl` stays the address of the container, `http://app:3000`
- Every request goes to `appUrl`; the `origin` header is `publicUrl`

**Behaviors**

1. The environment the runner writes has `APP_URL` `https://app.example.com`, for `local` and `s3`
2. `runScenario` and `runJobsScenario` with `appUrl` `http://app:3000` and `publicUrl` `https://app.example.com`: every request to the app starts with `http://app:3000/`, and every `origin` header is `https://app.example.com`. No request goes to `app.example.com`
3. A session cookie named `__Secure-better-auth.session_token` from the sign-in is sent back with the next requests

**Mutations to kill:** `origin` from `appUrl`; a request sent to `publicUrl`; `APP_URL` back to `http`.

## Gates

`npm run typecheck` and `npm test` in `gato/egress-check`, and the three sealed stacks in CI.
