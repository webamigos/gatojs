---
title: "An orphan sweep that lists a whole organization prefix deletes the objects of the next module that writes there; list only the prefixes you own"
areas: ["architecture"]
topics: ["storage", "uploads", "jobs", "isolation"]
---

# An orphan sweep that lists a whole organization prefix deletes the objects of the next module that writes there; list only the prefixes you own

**In short**: the `uploads` orphan job listed `orgs/<id>/` and deleted every object without an `Upload` row. That was correct while `uploads` was the only writer. Once `storage` let another module write `orgs/<id>/exports/...`, the sweep would have deleted those files as orphans.

**Context**: Spec and review of the `storage` module split (2026-12-04 to 2026-12-09), hazard H1.

**Problem**: "No database row means orphan" holds only for the prefix whose rows you own. A shared bucket has several writers, and a sweep cannot tell a foreign object from an orphan.

**Rule**: A sweep lists and deletes only `orgs/<id>/<namespace>/` for the namespaces it declares (for `uploads`, the declared purposes), never the parent prefix. Only a sweep of a deleted organization may cross namespaces, through `withoutStorageScope(reason, fn)`. A namespace equals the module key of its writer.

**Applies to**: `src/features/uploads/services/jobs/`, `src/features/storage/api.ts`, any future retention job.
