# A shared hook for "Load the current version"

Source request: four forms of a project built on GatoJS repeat the same ten lines after `RecordChangedNotice`, and the lines have a mistake. After the click they wait for any newer version, so when the refresh brings nothing new, the next refresh that nobody asked for here takes away the typed text. Task mode: strict. Integration branch: none. One task.

## T1. `useReloadedRecord`

**Branch:** `feat/use-reloaded-record` · Depends on: none · Status: in progress

Seam, `src/shared/hooks/use-reloaded-record.ts`:

```ts
export function useReloadedRecord<
  TRecord extends { version: string } | undefined,
>(
  latest: TRecord,
): {
  record: TRecord;
  reload: () => void;
  isReloading: boolean;
};
```

`latest` is the record from the page (a prop), `record` is the one the form edits. `reload` refreshes the page (`router.refresh()` from `@/i18n/routing`, in a transition) and takes over what the page has when that refresh ends. The form sits in a component with `key={record.version}`, so a new version starts it again with new values.

The skill `gato-new-module` names the hook next to `RecordChangedNotice`. The example form in the tests of `gato-cli` stays as it is: it also takes over the version of its own save and tells about a change before the person saves.

Versions: core next minor.

### Behaviors

Records in the examples: `{ version: "2026-12-31T10:00:00.000Z", title: "Roof" }` (v1) and `{ version: "2026-12-31T11:00:00.000Z", title: "Roof and windows" }` (v2).

1. First render with v1 → `record` is v1, `isReloading` is `false`, `router.refresh` was not called.
2. The page brings v2 without `reload` → `record` stays v1.
3. `reload()` → `router.refresh` called once, `isReloading` is `true` and `record` is v1 until the refresh ends; then `record` is v2 and `isReloading` is `false`.
4. The page had already brought v2 on its own, then `reload()` and the refresh ends with v2 → `record` is v2.
5. `reload()` and the refresh ends with v1 (nothing new) → `record` is v1. Later the page brings v2 without a click → `record` stays v1.
6. `reload()`, v2 arrives, and then the page brings v3 (`2026-12-31T12:00:00.000Z`) without a click → `record` stays v2. A second `reload()` → v3.
7. While the refresh runs, another refresh brings v2 before the end → `record` changes only when the refresh asked for ends.
8. A new record: `latest` is `undefined` → `record` is `undefined`; `reload()` that brings v1 → v1.
9. The refresh ends with a new object with the same version → `record` is still the same object as before (`toBe`), so the form does not start again.
10. In a form with `key={record.version}` and `RecordChangedNotice`: the typed text stays when v2 comes on its own; after a click on "Load the current version" the field shows "Roof and windows".

### Mutations to kill

- Taking over `latest` while the refresh still runs → 3, 7.
- Leaving the "waiting" state on after a refresh with the same version → 5.
- Taking over an object with the same version → 9.

Gates: `npm run verify`, mutation tests of the hook, `gato-code-review`.
