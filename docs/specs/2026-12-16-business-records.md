# Business records: status workflows, document numbering, company and person identifiers, archive, document generation

Status: **draft** (research only, no code). Date: 2026-12-16, against `main` at `d0bf0921` (GatoJS 0.113.1).
Context: [`docs/architecture/data-reports-mcp.md`](../architecture/data-reports-mcp.md) (Polish), section 9.
Clients are named only "Klient A", "Klient B" and "Klient C". Klient C is an advisory back-office (offers, contracts, orders) planned for a rewrite on GatoJS around May 2027; many 2027 projects are expected to need the same building blocks.

## Goals

Reusable GatoJS building blocks for apps built around business documents, in priority order:

1. **Status workflows** (P1): a declared set of statuses and allowed transitions per document type, a transition command that checks the role and the current status, and a full history (who, when, from, to, reason).
2. **Document numbering** (P1): per document type and organization, a format such as `DEAL/{n}/{MM}/{YYYY}`, a counter reset monthly or yearly (calendar year or the organization's fiscal year), no gaps or duplicates under concurrency.
3. **Company and person identifiers** (P1): a country-neutral core (identifier types, validation, lookup providers, caching, manual fallback when a register is down) with country packs. Poland (NIP, REGON, PESEL, KRS) is the first pack because Klient C needs it, but nothing in the core may assume Poland: a project in Germany, Czechia, the UK, Spain or the USA must work the same way with its own pack.
4. **Archive instead of delete** (P1): soft delete with `archivedAt`/`archivedBy`, restore, an "effects" preview before archiving (what else is affected), archived rows hidden by default in queries.
5. **Document generation from Word templates to PDF** (P3, least frequent): DOCX templates with placeholders filled from a record, conversion to PDF, a download history.

## Non-goals

- A general BPMN or workflow engine with timers and parallel branches.
- E-signature, national e-invoicing systems (for example KSeF in Poland), accounting.
- Editing documents in the browser (a rich-text editor is a separate topic).

## Current state (verified)

- No status workflow, transition history, soft delete or archive code exists in GatoJS (grep for `stateMachine`, `statusHistory`, `allowedTransitions`, `deletedAt`, `archivedAt`: no hits in `src/` or `prisma/`).
- No document numbering. Advisory locks exist as a pattern: `pg_advisory_xact_lock` in `src/features/api-keys/services/commands/api-key-commands.ts:64` and `src/features/users/services/commands/last-admin-guard.ts:11`.
- No company or person identifier code for any country (only Polish text in the `legal` module's content).
- GatoJS is international: English-first repository, locales per project (`pl` and `en` shipped), organization timezones. Market-specific rules must stay out of core.
- No document generation; `storage` and `uploads` exist for files (ADR-49, ADR-91); `encryption` exists for fields such as PESEL (ADR-58).
- Building blocks this spec relies on: `defineCommand`/`runCommand` with guards and hooks (ADR-62), `trackAudit`, `can(ctx, key)`, domain events (ADR-61), `jobs` for slow work.
- Klient C's current app (outside GatoJS, Poland only) has all five: status tables with transitions and history, `LEAD/n/MM/YYYY` numbering with an advisory lock, register lookups with checksum validation, soft delete with an effects dialog, DOCX templates converted to PDF through a separate conversion service.

## Proposed shape

### 1. Status workflows

```ts
export default defineWorkflows({
  "orders.order": {
    statuses: ["draft", "offered", "signed", "in-progress", "done", "cancelled"],
    initial: "draft",
    transitions: {
      offer: { from: ["draft"], to: "offered", permission: "orders.offer" },
      sign: { from: ["offered"], to: "signed", permission: "orders.sign" },
      cancel: { from: ["draft", "offered", "signed"], to: "cancelled", permission: "orders.cancel", reason: "required" },
    },
  },
});
```

- One generic table `StatusChange(organizationId, workflow, recordId, from, to, transition, actorId, reason, at)`; the record keeps its current `status` column.
- `transition(workflow, recordId, name, { reason })` runs as a command: guards, service-mode confirmation, permission, optimistic check of the current status, history row, domain event `<workflow>.transitioned`.
- `EXTENSION_POINTS.md` lists workflows, so a project can add a status or a transition without ejecting.

### 2. Document numbering

```ts
defineNumbering({ "orders.deal": { format: "DEAL/{n}/{MM}/{YYYY}", reset: "monthly" } });
```

- Table `NumberSequence(organizationId, key, period, last)`; `nextNumber(key, tx)` increments inside the caller's transaction with a row lock (or `pg_advisory_xact_lock`, the pattern already in the repo), so a rolled-back transaction does not burn a number.
- The period comes from the organization's timezone (`resolveTimezone`), not the server's. Formats are plain templates with no country-specific tokens.

### 3. Company and person identifiers (country-neutral core, country packs)

Core (no country knowledge):

```ts
defineIdentifierTypes({
  "pl.nip": { country: "PL", kind: "tax", subject: "company", normalize, validate, mask: false },
  "pl.pesel": { country: "PL", kind: "personal", subject: "person", normalize, validate, sensitive: true },
});

defineCompanyLookup({
  id: "pl.regon",
  countries: ["PL"],
  accepts: ["pl.nip", "pl.regon"],
  lookup: async ({ type, value, signal }) => ({ status: "found", company }),
});
```

- An identifier is always a pair `(type, value)`, never a bare "tax number" column. Models store `identifierType` + `identifierValue` (or a small `PartyIdentifier` table for several per party), so a German customer with a USt-IdNr and a Polish one with a NIP live in the same table.
- `validateIdentifier(type, value)`, `normalizeIdentifier(type, value)` and `lookupCompany({ type, value })` dispatch to the registered types and providers. The UI picks types by the party's country, labels come from the pack's messages.
- `sensitive: true` types (national personal ids) are stored with `encryption` plus a blind index for search and dedupe: `HMAC-SHA256(indexKey, organizationId + type + normalizedValue)`. A plain hash is not enough, because national ids have low entropy and can be brute-forced. `indexKey` is a separate secret from the encryption master key (its own env variable, rotatable with a re-index job); the helper `blindIndex(organizationId, type, value)` belongs in the `encryption` module, which today offers only the AES-GCM envelope, and are never returned by MCP tools or exports unless a permission allows it. The CSV import in the data-sync spec dedupes on that hash.
- Lookup results are cached per organization; `status: "unavailable"` lets the form continue with manual entry; providers declare rate limits like data-sync connectors.
- Cross-border: the EU VIES VAT check is its own provider (`eu.vies`, all EU countries), not part of any national pack.

Country packs (separate modules or packages, installed per project; examples to verify when each is built):

| Pack | Identifier types | Lookup providers |
| --- | --- | --- |
| PL (first, Klient C) | NIP, REGON (9 and 14 digits) and PESEL with checksums; KRS by format only (10 digits, no check digit), confirmed by a register lookup | government REGON service; KRS API; paid NIP APIs as optional adapters |
| DE | USt-IdNr, Steuernummer, Handelsregister number | VIES for USt-IdNr; Handelsregister has no simple free API (to check) |
| CZ | IČO, DIČ, rodné číslo | ARES |
| UK | Companies House number, VAT number, UTR | Companies House API; HMRC VAT check |
| ES | NIF, CIF, NIE | VIES for intra-EU VAT |
| US | EIN, SSN (sensitive), state registration numbers | no single federal company register (to check per state or a commercial provider) |

The core ships with no pack; `create-gato-app` can offer packs by country. Validators are pure functions with property tests in each pack; a type without a check digit validates its format only and relies on the lookup to confirm the entry.

### 4. Archive instead of delete

- Convention: `archivedAt DateTime?`, `archivedBy String? @db.Uuid` on archivable models.
- Queries exclude archived rows by default through a Prisma extension next to the tenant-scope guard; `withArchived(fn)` reads them explicitly.
- `defineArchivable({ model, effects: async (id, tx) => [...] })` lists what else changes (for example "2 offers and 1 contract are archived too"); the UI shows it before confirming; restore reverses it.
- A retention job can hard-delete archived rows after a configured time (GDPR erasure).

### 5. Document generation (P3)

- Templates (DOCX with placeholders) stored through `storage`; placeholders validated against a declared field list when a template is uploaded.
- Filling and conversion run as a job; conversion to PDF through a separate service (Klient C uses one in a container) behind an interface, so a project can pick another.
- `DocumentRender(recordId, templateId, version, fileId, requestedBy, at)` as the download history.

## Decisions

| # | Question | Options | Recommendation |
| --- | --- | --- | --- |
| B1 | Workflow history storage | one generic `StatusChange` table; a history table per model | one generic table, indexed by `(organizationId, workflow, recordId)` |
| B2 | Where these live | one `business-records` module; separate small modules; core | separate small modules (`workflows`, `numbering`, `pl-registers`, `archive`, `documents`) so a project installs only what it needs; validators possibly in a package |
| B3 | Numbering lock | row lock on `NumberSequence`; advisory lock | row lock (no raw SQL needed, works with the tenant-scope guard); advisory lock only if contention shows up |
| B4 | Archive filtering | Prisma extension by default; explicit filter in each query | Prisma extension by default, like the tenant-scope guard; explicit opt-out |
| B5 | Identifiers and registers | Polish fields on models; country-neutral core with country packs | country-neutral core (`defineIdentifierTypes`, `defineCompanyLookup`) with packs; PL first, the core never names a country |
| B7 | Where packs live | in the GatoJS repository; separate npm packages | GatoJS modules in the repository at first (one per country), so CI tests them; split later if they grow |
| B6 | PDF conversion | external conversion service; a library in Node | external service behind an interface (DOCX fidelity is poor in pure Node libraries) |

## Open questions

1. Do workflows need time-based transitions (for example "offer expires after 30 days")? That would use `jobs` schedules.
2. Should numbering allow manual override with a uniqueness check (imported historical documents)?
5. Numbering formats and document types: are there legal requirements per country (for example invoice numbering rules) that the numbering block must allow, without encoding any one country?
3. Which registers (per country) have API keys or contracts we already hold?
4. Is the "effects" preview generic enough to share with organization deletion in core?

## Rough estimate

| Block | Days | Who |
| --- | --- | --- |
| Status workflows | 6 to 8 | S (engine, guards), J (history view, tests) |
| Document numbering | 2 to 3 | S |
| Identifiers core: types, dispatch, storage convention, sensitive handling | 3 to 4 | S |
| PL pack: validators and REGON lookup | 3 to 4 | J with S review |
| Each further country pack | 2 to 4 | J with S review |
| Archive with effects preview | 5 to 7 | S (Prisma extension), J (dialog, restore) |
| Document generation (P3) | 6 to 9 | S |
