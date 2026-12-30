# Translations: the same variables and every plural form

The test `src/__tests__/architecture/i18n-keys-exist-in-every-locale.test.ts` compares only the keys. A translation with a misspelt variable (`{naem}`) or without a plural form passes, and a person sees a broken text. The first run over the repository found one: `workflows` has the Polish text "od # dni" without `few` and `many`. One task, one pull request. It works in this repository and in every generated project, for any languages, without a new dependency.

## Decisions

1. **Same variables and tags:** for a key present in several locales, every locale must have every argument and rich-text tag that any other locale has. The parser is the existing `messagePlaceholders` from `src/i18n/message-format.ts`.
2. **A text that is not a valid ICU message** is a finding, not a crash, and gets no further findings.
3. **Plural forms:** each `plural` and `selectordinal` must name every form that the locale uses for whole numbers from 0 to 200, read from `Intl.PluralRules` of the matching type. Polish needs `one`, `few`, `many`; English `one` and `other`; Spanish `one` and `other`, not the `many` that `Intl` keeps for millions. The parser already requires `other`. An exact case (`=0`) does not replace a form.
4. **English copies are not translated yet:** `gato locales` fills a new language with English texts. A text equal to the one under the same key in `en.json` of the same directory gets no plural finding in another locale. `en.json` counts also when English is not a language of the project. English itself is always checked.
5. **Where:** a new file `scripts/lib/architecture/i18n-messages.ts` with `checkI18nMessages(root, locales): string[]`; the directories and reading of files are shared with `i18n-keys.ts`, not copied. Missing files and missing keys stay with `checkI18nKeys` and are not repeated here.
6. The Polish text of `workflows` gets `few` and `many`.

## Signature and output

`checkI18nMessages(root: string, locales: readonly string[]): string[]`: files in the order of `checkI18nKeys` (shared directory first, then modules by name), locales in the given order, keys ascending; for one key first the missing variables, then the plural findings in the order of the text.

- missing variable: `src/features/x/i18n/pl.json: a.b: {name} is missing, en has it` (the first locale in the given order that has it; tags as `<link>`)
- not ICU: `src/features/x/i18n/pl.json: a.b: not a valid ICU message`
- missing forms: `src/features/x/i18n/pl.json: a.b: {count} has no plural form few, many` (forms in the order zero, one, two, few, many, other)

## Behaviors

Locales `["pl", "en"]` unless stated otherwise.

- pl `Witaj {naem}`, en `Hello {name}` → two findings: pl misses `{name}` (en has it), en misses `{naem}` (pl has it)
- the same variables in another order, or used twice in one language → none
- `{n, number}` against `{n}` → none
- a variable only inside a plural branch or inside a tag counts
- en `<link>terms</link>`, pl `regulamin` → pl misses `<link>`
- pl `Zapisz {`, en `Save` → `not a valid ICU message` for pl, nothing else for the key
- pl `{count, plural, one {# plik} other {# pliku}}`, en with `one` and `other` → pl has no `few, many`
- pl with `one`, `few`, `many`, `other` → none
- pl `{count, plural, =0 {brak} one {#} few {#} other {#}}` → no `many`
- en `{count, plural, other {# files}}` → en has no `one`
- a plural inside a `select` branch, inside a tag and inside another plural is checked too
- en `{n, selectordinal, one {#st} other {#th}}` → en has no `two, few`; pl `{n, selectordinal, other {#.}}` → none
- `["es", "en"]`: es with `one` and `other` → none
- `["cs", "en"]`: cs text equal to the English one with `one` and `other` → none; a translated cs text with `one` and `other` → no `few`
- `["cs"]` with an `en.json` on disk: a copy → none; a translation without `few` → finding; variables are compared only among the listed locales
- `["pt-BR", "en"]` works with a region in the code
- a key or a file missing in one locale → nothing about that key or file; the texts that exist are still checked
- a value that is not a string (array, null, number) → skipped
- a text with two plurals of the same variable, both incomplete → one finding for each
- the repository's own files → `[]`; in `workflows` pl `emails.*.days` has `=0`, `one`, `few`, `many`, `other`, and 3 days read "od 3 dni", 5 days "od 5 dni"

## Mutations to kill

- only one direction of the comparison; tags ignored; nested messages not visited
- `selectordinal` read with the cardinal rules
- the copy rule applied to variables, to English itself, or to every text
- the range of numbers cut so that `few` or `many` of Polish disappears

## Versions

Core and `workflows` get the next free patch numbers at the time of the merge. The release note says that `npm test` of a project may now point at its own translations, with an example of a fix.
