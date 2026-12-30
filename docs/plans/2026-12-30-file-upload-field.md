# The upload field, after its first use on a page

A project put `<FileUpload>` on a page where a command attaches the uploaded file to a record. A run in a real browser showed four gaps. One task, one pull request, module `uploads`.

## Decisions

1. **One confirmation in service mode.** `onUploaded(upload, { confirmation })` gets the confirmation that the person gave for the upload (`undefined` outside service mode). The caller passes it to its command: `attachCommand(input, confirmation)`. One decision covers one action, "add this file to this record", and the server still checks the confirmation of each call against the active organization. A caller that ignores the second argument works as today. `useServiceModeAction` does not change.
2. **The field waits for its caller.** `onUploaded` may return a promise. Until it settles the field stays disabled and shows that the file is being saved. `false`, or a rejected promise, means "not used": the field shows no success text and no picture; the caller shows its own error. Every other value, also `undefined`, means success, as today.
3. **Texts in the language of the app.** The browser writes "Choose File, No file chosen" in its own language. The native input stays in the page and in the tab order, but only its label and our button text are visible; keyboard, screen reader, `accept` and dropping a file on the field work as before. The accessible name stays `file-label`.
4. **The reason of a refusal.** The text comes from the error code in the answer when it is a known upload code with a text, else from the status, as today. An empty file says that it is empty. For `unsupported_type` with `accept` set, the text names the allowed types and says that the content must match, because a renamed file has a correct name.

## The error body of the upload routes

`POST /api/uploads` and `POST /api/uploads/raw` answer a refusal with `{ "error": "<route code>" }`. The route code has underscores and no `uploads.` prefix; `ANSWERS` in `services/commands/create-upload.ts` maps the module codes to it. The answer never holds `uploads.empty`. The routes do not change: other clients read them.

| Status | `error` | Text |
| --- | --- | --- |
| 400 | `empty` | `errors.empty` |
| 400 | `invalid_image` | `errors.invalid-image` |
| 400 | `invalid_input` (also for `uploads.incomplete`) | `errors.invalid-input` |
| 400 | `unknown_purpose` | `errors.unknown-purpose` |
| 413 | `too_large` | `errors.too-large` |
| 415 | `unsupported_type` | `errors.unsupported-type`, with `accept` `error-not-allowed-type` |
| 500 | `resize_unavailable` | `errors.resize-unavailable` |
| 500 | `storage_failed` (also for `uploads.exists`) | `errors.storage-failed` |
| 401, 403 | `unauthorized` | by status |
| 403 | the translated text of the missing confirmation, not a code | by status |
| 404 | `not_found`: the module is off, not a missing file | by status; a plain change of `_` to `-` would show "The file was not found" |
| 411 | `length_required` | by status |

Not in this task: deleting an upload that the caller did not use (needs its own decision), a format of file sizes, several files at once.

## Behaviors

**1. Confirmation**

- service mode, the person confirms once → `onUploaded` gets `{ confirmation: { serviceModeConfirmed: true, organizationId: "org-1" } }`, the same as in the request header; no second dialog
- no service mode → `{ confirmation: undefined }`
- "Cancel" in the dialog → no request, no call of `onUploaded`

**2. Waiting**

- `onUploaded` returns a pending promise → the field is disabled and the status says `Saving…` / `Zapisuję…`; after `undefined` → `File uploaded: a.step`, the field is enabled
- it resolves to `false` → no success text, no picture, the field is enabled, the focus is on the field when it was there or nowhere
- it rejects → the same as `false`, and no unhandled rejection
- it throws at once → the same as a rejection
- it returns nothing or any other value that is not a promise → success at once, as today, and `Saving…` is never shown; `false` without a promise means "not used"
- while it waits there is no progress bar and no `Cancel upload`: the file is already stored
- the person moved to another field during the wait → the focus stays there
- the component leaves the page while it waits → no error, no state change

**3. Texts**

- in `pl` the visible button says `Wybierz plik`, in `en` `Choose a file`; the native text of the input is not visible
- `getByLabelText("Choose a file")` is still the input of type `file`; Tab reaches it once; focus is visible on the button
- while sending, the input is disabled and the button looks disabled
- choosing the same file twice sends it twice, as today

**4. Reasons**

- 400 with `empty` → `The file is empty` / `Plik jest pusty`
- 415 with `unsupported_type`, `accept=".step,.stp"` → `This is not a file of an allowed type (.step, .stp). A changed extension is not enough.` / `To nie jest plik dozwolonego typu (.step, .stp). Sama zmiana rozszerzenia nie wystarczy.`; without `accept`, or with no type in it (`" , "`) → `Unsupported file type`, as today; spaces around the types do not show
- 413 with `too_large` → `File is too large`
- an unknown code, a code of another module or no body → the text by status, as today; an unknown code is never shown to the person
- the time limit (408, a cut connection after 295 s) → as today, before any code

## Signatures

```ts
export interface UploadedOptions {
  confirmation: ServiceModeConfirmation | undefined;
}
onUploaded: (upload: UploadResponse, options: UploadedOptions) => unknown;
```

`unknown`, because a caller that returns something else today, such as the length of a list, must still compile. New message keys: `saving` and `error-not-allowed-type` (with `{types}`). The button text is `file-label`.

## Checks in a real browser

jsdom has no layout, no file chooser and no native text of an input, so no unit test covers these:

- the native text of the input ("Choose File, No file chosen") is not visible, in `en` and in `pl`
- a click on the visible button opens the file chooser; Space and Enter on the focused input do too
- the focus ring is visible on the button after Tab, in light and dark
- a file dropped on the button is sent; a file dropped while the field sends or saves is not, and the browser does not open it
- the button looks disabled while the field sends and saves
- a screen reader reads the name of the field once
- after a wait the focus is on the field again

## Mutations to kill

- the confirmation not passed, or passed when the person cancelled
- `false` or a rejection treated as success; the field enabled before the promise settles
- the code of the answer ignored, or shown without a text

## Versions and documents

`uploads` gets a minor version. The skill `gato-new-module` or the page of the module gets a short example of attaching a file with one confirmation. Screenshots: idle, sending, saving, success, refusal; light and dark, 1440 and 390, `en` and one in `pl`.
