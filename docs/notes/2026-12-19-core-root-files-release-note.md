# Release note: core 0.76.1 stops shipping tool-specific root files (DEV-1086)

Squash body for `chore(core):`. Core 0.76.1 (patch): only the core manifest's `files` change, no code.

## Changed

- **`.coderabbit.yaml` is no longer a core file.** It configures reviews of the GatoJS repository and stays there. CodeRabbit is optional (ADR-55): a project that wants it adds its own `.coderabbit.yaml` (the one in the GatoJS repository can be a starting point). The `gato-code-review` and `gato-ship` skills say so.
- **`railway.toml` is removed from core and from the GatoJS repository.** Railway deprecated `railway.toml`/`railway.json` in favour of Infrastructure as Code (`.railway/railway.ts`, `railway config migrate`) and stops reading the files on 2027-01-01 ([config as code](https://docs.railway.com/config-as-code), [infrastructure as code](https://docs.railway.com/infrastructure-as-code)). Set the values in the Railway dashboard or your own IaC file: builder `Dockerfile`, pre-deploy `node_modules/.bin/prisma migrate deploy`, start command `node server.js`, healthcheck path `/api/healthcheck`, restart on failure (at most 3 retries). See `docs/self-hosting.md#railway`. A GatoJS IaC replacement is a separate spike (DEV-1058).

## What `gato update` does in an existing project

- A copy identical to the one GatoJS shipped is **removed** (listed as `removed` in the plan; `gato update --dry-run` shows it first).
- A copy the project changed is **left in place** and reported as `needs decision` ("changed in the project, deleted in the kit"); the update exits with code 1 until the project decides.
- A project that deploys on Railway with an unchanged `railway.toml` loses it on update: enter the settings above in the dashboard before updating, or restore the file from git (`git checkout HEAD -- railway.toml`) and keep it as its own file until 2027-01-01.
- The same applies to `.coderabbit.yaml`: restore it from git to keep using it.
