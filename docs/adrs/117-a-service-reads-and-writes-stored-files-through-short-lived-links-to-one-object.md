# ADR-117: A service reads and writes stored files through short-lived links to one object

**Status:** Accepted
**Date:** 2026-12-25
**Decided by:** the owner, with an agent

## Context

A module can send its work to a backend in another language ([ADR-111](111-modules-call-their-own-backend-through-one-signed-client-with-a-required-caller.md)). The body of such a call is limited to 1 MiB, but the work is often about files of many megabytes. The service must get the input and give back the result without access to the files of other organizations.

## Decision

- `createReadLink(scope, key, options)` and `createWriteLink(scope, key, options)` from `@/features/storage/api` make a link to one object. They check the scope of the key as `getObject` does.
- A link is made in a job or a command and goes only into the signed body of a service call. It is for a server, not for a browser.
- A link lives 15 minutes by default and 6 hours at most.
- A write link needs `contentType` and `maxBytes`, and it only creates a new object: it never replaces one.
- With `s3` the link is a presigned URL. With `local` it opens the route `/api/storage/links/<token>`. The token holds the key, the direction, the expiry, the type and the size limit. A key derived from `BETTER_AUTH_SECRET` signs it.

## Rejected alternatives

- The client sends the bytes in the call: every file goes through the app twice.
- The service gets its own storage credentials: it could then read the files of every organization.
- Links only with `s3`: `local` is the default, so the feature would not work in a new project.

## Consequences

- A link cannot be revoked. Give it the shortest lifetime that covers the work.
- S3 does not enforce `maxBytes`. The job checks the size of the result before it uses it, and deletes a result that is too large.
- A service can write an object that was deleted again until the write link expires. Deleting a record must take this into account.
- Whoever reads a link can use it. It never goes into a log, a job payload, the audit log or an answer to a browser.

## Enforcement

- `src/features/storage/__tests__/links-route.test.ts`, `links-signature.test.ts` and `api-links.test.ts`; `src/features/storage/services/__tests__/service-links.integration.test.ts` runs against a real S3 server.
- `src/shared/lib/redaction/__tests__/redact-storage-links.test.ts` and `src/shared/lib/__tests__/logger-storage-links.test.ts` keep links out of the logs.
- Review only: where a link is made, what it is sent to, and the size check of a result (`gato-code-review`, `gato-security-review`).

## Sources

- [Spec](../specs/2026-12-24-apps-with-an-existing-backend.md), decisions D1 and D2.
- PR #670.
