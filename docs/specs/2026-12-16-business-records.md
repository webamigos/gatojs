# Business records: status workflows, document numbering, company and person identifiers, archive, document generation

Status: 1.0 scope (sections 1 and 2) accepted 2026-12-22, planned 2026-12-24 and built as the modules `workflows` and `numbering`. Section 4 (archive) added to the 1.0 scope by the owner on 2026-12-27 and planned, no code yet. The rest is a draft (no code). Date: 2026-12-16, against `main` at `e5f966a7` (GatoJS 0.114.0, core 0.71.0).
Context: [`docs/architecture/data-reports-mcp.md`](../architecture/data-reports-mcp.md), sections 3.8, 5.6 and 8.
Plan for sections 1 and 2: [`docs/plans/2026-12-24-status-workflows-and-numbering.md`](../plans/2026-12-24-status-workflows-and-numbering.md). **Where the two differ, the plan is right:** the owner accepted its changes on 2026-12-24 (typed objects and a command of the project instead of a registry and one shared command).
Plan for section 4: [`docs/plans/2026-12-27-archive.md`](../plans/2026-12-27-archive.md). **Where the two differ, the plan is right**: the owner accepted it on 2026-12-27, with an optional reason for the archive.
Earlier overview: [`docs/plans/2026-12-16-data-reports-mcp.md`](../plans/2026-12-16-data-reports-mcp.md), "Business records".

## Scope for the 1.0 milestone (decided 2026-12-22, archive added 2026-12-27)

The owner decided to ship two blocks before the 1.0 milestone, after the MCP work: **status workflows** (section 1) and **document numbering** (section 2). Numbering allows a manual override with a uniqueness check, so historical documents can be imported.

On 2026-12-27 the owner added a third block: **archive instead of delete** (section 4). It includes an optional reason (`archiveReason`). The plan lists the parts that come later.

After 1.0: company and person identifiers with country packs, document generation, and status changes driven by time. The sections below keep their design; sections 1, 2 and 4 have a plan.

## Goals

Reusable GatoJS building blocks for apps built around business documents, in priority order:

1. **Status workflows** (P1): a declared set of statuses and allowed transitions per document type, a transition command that checks the role and the current status, and a full history (who, when, from, to, reason).
2. **Document numbering** (P1): per document type and organization, a format such as `REQ/{n}/{MM}/{YYYY}`, a counter reset monthly or yearly (calendar year or the organization's fiscal year), no gaps or duplicates under concurrency.
3. **Company and person identifiers** (P1): a country-neutral core (identifier types, validation, lookup providers, caching, manual fallback when a register is down) with country packs. Nothing in the core may assume a country: a project in any country works the same way with its own pack.
4. **Archive instead of delete** (P1): soft delete with `archivedAt`/`archivedBy`, restore, an "effects" preview before archiving (what else is affected), archived rows hidden by default in queries.
5. **Document generation from Word templates to PDF** (P3, least frequent): DOCX templates with placeholders filled from a record, conversion to PDF, a download history.

## Non-goals

- A general BPMN or workflow engine with timers and parallel branches.
- E-signature, national e-invoicing systems, accounting.
- Editing documents in the browser (a rich-text editor is a separate topic).

## Current state (verified)

- No status workflow, transition history, soft delete or archive code exists in GatoJS (grep for `stateMachine`, `statusHistory`, `allowedTransitions`, `deletedAt`, `archivedAt`: no hits in `src/` or `prisma/`).
- No document numbering. Advisory locks exist as a pattern: `pg_advisory_xact_lock` in `src/features/api-keys/services/commands/api-key-commands.ts:64` and `src/features/users/services/commands/last-admin-guard.ts:11`.
- No company or person identifier code for any country.
- GatoJS is international: English-first repository, locales per project (`pl` and `en` shipped), organization timezones. Market-specific rules must stay out of core.
- No document generation; `storage` and `uploads` exist for files (ADR-49, ADR-91); `encryption` exists for sensitive fields (ADR-58).
- Ids are native `uuid` columns; actor columns such as `archivedBy` use `@db.Uuid` (ADR-98).
- Building blocks this spec relies on: `defineCommand`/`runCommand` with guards and hooks (ADR-62), `trackAudit`, `can(ctx, key)`, domain events (ADR-61), `jobs` for slow work.

## Proposed shape

### 1. Status workflows

Built as the module `workflows`. The code differs from the sketch below: see the [plan](../plans/2026-12-24-status-workflows-and-numbering.md) (D1 to D18, W1 to W6) and [ADR-118](../adrs/118-a-status-change-is-an-update-with-a-condition-on-the-old-status-made-by-one-engine-through-the-projects-own-command.md).

```ts
export default defineWorkflows({
  "requests.request": {
    statuses: [
      "draft",
      "submitted",
      "approved",
      "in-progress",
      "done",
      "cancelled",
    ],
    initial: "draft",
    transitions: {
      submit: {
        from: ["draft"],
        to: "submitted",
        permission: "requests.submit",
      },
      approve: {
        from: ["submitted"],
        to: "approved",
        permission: "requests.approve",
      },
      cancel: {
        from: ["draft", "submitted", "approved"],
        to: "cancelled",
        permission: "requests.cancel",
        reason: "required",
      },
    },
  },
});
```

- One generic table `StatusChange(organizationId, workflow, recordId, from, to, transition, actorId, reason, at)`; the record keeps its current `status` column.
- `transition(workflow, recordId, name, { reason })` runs as a command: guards, service-mode confirmation, permission, optimistic check of the current status, history row, domain event `<workflow>.transitioned`.
- `EXTENSION_POINTS.md` lists workflows, so a project can add a status or a transition without ejecting.

### 2. Document numbering

Built as the module `numbering`. The code differs from the sketch below: see the [plan](../plans/2026-12-24-status-workflows-and-numbering.md) (D19 to D29, N1 to N3) and [ADR-116](../adrs/116-a-document-number-comes-from-a-counter-row-in-the-callers-transaction-and-the-database-decides-about-uniqueness.md).

```ts
defineNumbering({
  "requests.request": { format: "REQ/{n}/{MM}/{YYYY}", reset: "monthly" },
});
```

- A format must contain every date token its reset period needs: a monthly reset needs `{MM}` and `{YYYY}` (or `{YY}`), a yearly reset needs `{YYYY}` (or a fiscal-year token); `defineNumbering` rejects a format that cannot tell its periods apart (for example `REQ/{n}/{YYYY}` with a monthly reset), so numbers stay unique.
- Table `NumberSequence(organizationId, key, period, last)`; `nextNumber(key, tx)` increments inside the caller's transaction with a row lock (or `pg_advisory_xact_lock`, the pattern already in the repository), so a rolled-back transaction does not burn a number.
- The period comes from the organization's timezone (`resolveTimezone`), not the server's. Formats are plain templates with no country-specific tokens.

### 3. Company and person identifiers (country-neutral core, country packs)

Core (no country knowledge):

```ts
defineIdentifierTypes({
  "pl.nip": {
    country: "PL",
    kind: "tax",
    subject: "company",
    normalize,
    validate,
    mask: false,
  },
  "pl.pesel": {
    country: "PL",
    kind: "personal",
    subject: "person",
    normalize,
    validate,
    sensitive: true,
  },
});

defineCompanyLookup({
  id: "pl.regon",
  countries: ["PL"],
  accepts: ["pl.nip", "pl.regon"],
  lookup: async ({ type, value, signal }) => ({ status: "found", company }),
});
```

- An identifier is always a pair `(type, value)`, never a bare "tax number" column. Models store `identifierType` + `identifierValue` (or a small `PartyIdentifier` table for several per party), so a German customer with a USt-IdNr and a Polish one with a NIP live in the same table.
- `validateIdentifier(type, value)`, `normalizeIdentifier(type, value)` and `lookupCompany({ type, value })` dispatch to the registered types and providers. The UI picks types by the party's country; labels come from the pack's messages.
- `sensitive: true` types (national personal ids) are stored with `encryption` plus a blind index for search and dedupe: `HMAC-SHA256(indexKey, encode(organizationId, type, normalizedValue))`, where `encode` length-prefixes each field (for example `<len>:<value>` per field), so `x.tax` + `12` and `x.tax1` + `2` never produce the same input. A plain hash is not enough, because national ids have low entropy and can be brute-forced. `indexKey` is a separate secret from the encryption master key (its own environment variable, rotatable with a re-index job). The helper `blindIndex(organizationId, type, value)` belongs in the `encryption` module, which today offers only the AES-GCM envelope. Sensitive values are never returned by MCP tools or exports unless a permission allows it. The CSV import in the [data-sync spec](2026-12-16-data-sync.md) dedupes on that index.
- Lookup results are cached per organization; `status: "unavailable"` lets the form continue with manual entry; providers declare rate limits like data-sync connectors.
- Cross-border: the EU VIES VAT check is its own provider (`eu.vies`, all EU countries), not part of any national pack.

Country packs (separate modules, installed per project; examples to verify when each is built):

| Pack | Identifier types                                                                                                                      | Lookup providers                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| PL   | NIP, REGON (9 and 14 digits) and PESEL with checksums; KRS by format only (10 digits, no check digit), confirmed by a register lookup | government REGON service; KRS API; paid NIP APIs as optional adapters            |
| DE   | USt-IdNr, Steuernummer, Handelsregister number                                                                                        | VIES for USt-IdNr; Handelsregister has no simple free API (to check)             |
| CZ   | IČO, DIČ, rodné číslo                                                                                                                 | ARES                                                                             |
| UK   | Companies House number, VAT number, UTR                                                                                               | Companies House API; HMRC VAT check                                              |
| ES   | NIF, CIF, NIE                                                                                                                         | VIES for intra-EU VAT                                                            |
| US   | EIN, SSN (sensitive), state registration numbers                                                                                      | no single federal company register (to check per state or a commercial provider) |

The core ships with no pack; the first pack is built by the first project that needs it, and `create-gato-app` can offer packs by country. Validators are pure functions with property tests in each pack; a type without a check digit validates its format only and relies on the lookup to confirm the entry.

### 4. Archive instead of delete

In the 1.0 scope since 2026-12-27. The accepted [plan](../plans/2026-12-27-archive.md) has a smaller design than the sketch below: the filter is filled in by a Prisma extension, a query asks for archived rows by itself instead of `withArchived(fn)`, the code is in core, and the effects preview and the retention job come after 1.0.

- Convention: `archivedAt DateTime?`, `archivedBy String? @db.Uuid` on archivable models.
- Queries exclude archived rows by default through a Prisma extension next to the tenant-scope guard; `withArchived(fn)` reads them explicitly.
- `defineArchivable({ model, effects: async (id, tx) => [...] })` lists what else changes (for example "2 attachments and 1 related record are archived too"); the UI shows it before confirming; restore reverses it.
- Row scopes ([architecture](../architecture/data-reports-mcp.md) 5.2) apply to archive views as well.
- A retention job can hard-delete archived rows after a configured time (erasure requests).

### 5. Document generation (P3)

- Templates (DOCX with placeholders) stored through `storage`; placeholders validated against a declared field list when a template is uploaded.
- Filling and conversion run as a job; conversion to PDF through a separate service (for example one running in a container) behind an interface, so a project can pick another.
- `DocumentRender(recordId, templateId, version, fileId, requestedBy, at)` as the download history.

## Decisions

| #   | Question                  | Options                                                                    | Recommendation                                                                                                                                                      |
| --- | ------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Workflow history storage  | one generic `StatusChange` table; a history table per model                | one generic table, indexed by `(organizationId, workflow, recordId)`                                                                                                |
| B2  | Where these live          | one `business-records` module; separate small modules; core                | separate small modules (`workflows`, `numbering`, `identifiers`, `archive`, `documents`) so a project installs only what it needs; validators possibly in a package |
| B3  | Numbering lock            | row lock on `NumberSequence`; advisory lock                                | row lock (no raw SQL needed, works with the tenant-scope guard); advisory lock only if contention shows up                                                          |
| B4  | Archive filtering         | Prisma extension by default; explicit filter in each query                 | Prisma extension by default, like the tenant-scope guard; explicit opt-out                                                                                          |
| B5  | Identifiers and registers | country-specific fields on models; country-neutral core with country packs | country-neutral core (`defineIdentifierTypes`, `defineCompanyLookup`) with packs; the core never names a country                                                    |
| B6  | PDF conversion            | external conversion service; a library in Node                             | external service behind an interface (DOCX fidelity is poor in pure Node libraries)                                                                                 |
| B7  | Where packs live          | in the GatoJS repository; separate npm packages                            | GatoJS modules in the repository at first (one per country), so CI tests them; split later if they grow                                                             |

## Open questions

1. [answered: after 1.0] Do workflows need time-based transitions (for example "a request expires after 30 days")? That would use `jobs` schedules.
2. [answered: yes, with a uniqueness check] Should numbering allow manual override with a uniqueness check (imported historical documents)?
3. Numbering formats: are there legal requirements per country (for example invoice numbering rules) that the numbering block must allow, without encoding any one country?
4. Which registers (per country) need API keys or contracts, and who holds them: GatoJS docs or each project?
5. [answered in the archive plan, D8: no preview in 1.0, so nothing to share] Is the "effects" preview generic enough to share with organization deletion in core?

## Rough estimate

Person-days for one person, tests included. **J**: junior with review; **S**: senior.

| Block                                                                                  | Days   | Who                                         |
| -------------------------------------------------------------------------------------- | ------ | ------------------------------------------- |
| Status workflows                                                                       | 6 to 8 | S (engine, guards), J (history view, tests) |
| Document numbering                                                                     | 2 to 3 | S                                           |
| Identifiers core: types, dispatch, storage convention, sensitive handling, blind index | 3 to 4 | S                                           |
| First country pack: validators and one lookup provider                                 | 3 to 4 | J with S review                             |
| Each further country pack                                                              | 2 to 4 | J with S review                             |
| Archive with effects preview                                                           | 5 to 7 | S (Prisma extension), J (dialog, restore)   |
| Document generation (P3)                                                               | 6 to 9 | S                                           |
