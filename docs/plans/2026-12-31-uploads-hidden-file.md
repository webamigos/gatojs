# A file that a person cannot see answers "not found"

Date: 2026-12-31 · Status: accepted by the owner · Module: `uploads`

## Problem

`deleteUploadCommand` answers `uploads.delete-denied` for a file of another person and `uploads.delete-failed` for an id that does not exist. A member who has an id learns from the answer that the file exists. A role with `uploads.delete-others` and without `uploads.view-all` deletes files it cannot see. The list of files already uses `uploadScope`; the command does not.

## Decision

The command finds the file through `uploadScope.where(context, { id, organizationId })`. A file outside the scope is the same as no file: `failure("uploads.not-found")`. The permission `uploads.delete-others` is still checked for a file that the person sees. The exception of the command leaves `DATA_SCOPE_EXCEPTIONS`.

No change: the link of a file (`readUploadForDownload`), `openUpload` and `deleteUpload` for server code, `uploads.delete-failed` for a stored key outside the organization and for an unexpected error.

## Behaviors

Organization A, files of person 1 and person 2. Nothing below that is refused deletes a row or an object, writes an audit entry or emits an event.

| Who (in organization A)           | File                         | Result                       |
| --------------------------------- | ---------------------------- | ---------------------------- |
| `member`, person 1                | own                          | `{ success: true }`          |
| `member`, person 1                | of person 2                  | code `uploads.not-found`     |
| `member`, person 1                | without an uploader (`null`) | code `uploads.not-found`     |
| anybody                           | unknown id                   | code `uploads.not-found`     |
| anybody, also `owner`             | of organization B            | code `uploads.not-found`     |
| `owner`, `admin`, global admin    | of person 2                  | `{ success: true }`          |
| custom role, `view-all` only      | of person 2                  | code `uploads.delete-denied` |
| custom role, `view-all` only      | own                          | `{ success: true }`          |
| custom role, `delete-others` only | of person 2                  | code `uploads.not-found`     |
| `owner`                           | key outside organization A   | code `uploads.delete-failed` |

The whole answer for a file of person 2 equals the whole answer for an unknown id: pl `{ success: false, code: "uploads.not-found", error: "Nie znaleziono pliku" }` (take the exact text from `i18n/pl.json`), en `"The file was not found"`.

`DATA_SCOPE_EXCEPTIONS` has no key that ends with `upload-commands.ts#deleteUpload`, and the architecture test still finds no problem.

## Mutations to kill

- the scope replaced by `{ id, organizationId }`;
- the check of `delete-others` removed;
- `organizationId` removed from the filter;
- `uploads.not-found` replaced by another code.
