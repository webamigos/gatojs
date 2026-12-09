---
title: "`gato update` reads only the installed modules, so a module split that adds `requires` on a new module needs `update` to install it"
areas: ["process"]
topics: ["update", "modules", "release", "cli"]
---

# `gato update` reads only the installed modules, so a module split that adds `requires` on a new module needs `update` to install it

**In short**: splitting `storage` out of `uploads` and adding `requires: ["storage"]` made `gato update` stop for every existing project, because the project did not list `storage` and `update` only reads the manifests of installed modules.

**Context**: Planning the `storage` module (2026-12-04); ADR-47 had named this as a consequence and told releases to avoid it.

**Problem**: Extracting a module from an installed one is a normal refactor, but the update plan never looked at modules a project lacks, so the new module and its files could not arrive.

**Rule**: A split ships together with the CLI change that makes `update` install modules newly required by installed modules, in the same release (one integration branch, one merge). Test it on a project fixture that lacks the new module, including `--dry-run`.

**Applies to**: `packages/gato-cli/src/update/`, ADR-47, ADR-87, every release that moves code between modules.
