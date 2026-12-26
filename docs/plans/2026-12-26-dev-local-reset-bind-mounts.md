# `dev:local -- --reset` deletes the local data

Source request: a bug report from the maintainer. In a project made with `create-gato-app`, `npm run dev:local -- --reset` keeps the database. Base: `main` at `82439c6`. Task mode: strict (`npm run task:mode`).

Integration branch: none.

## Verified current state

- `reset` in `scripts/lib/dev-local/run.ts` only runs `docker compose -p <project> down -v`. `-v` removes Docker volumes; `docker-compose.yml` has none. Its data is in bind mounts: `./volumes/postgres`, `./volumes/redis`, `./volumes/minio`. Local uploads are in `./volumes/uploads` (`DEFAULT_LOCAL_STORAGE_PATH`).
- `create-gato-app` and `gato-cli` do not change the `volumes` of the Compose file, so a project has the same bug.
- Reproduced on Docker 29.10.2 with this `docker-compose.yml`: a table made before `--reset --yes` (exit 0) is still there after it.
- On Linux `volumes/postgres` belongs to uid 999 with mode `0700`, and Docker creates `volumes` as root. A normal user cannot delete the data from the host.

## Decisions

- **Keep the bind mounts.** Named volumes would make `down -v` enough, but every existing project would lose sight of its database after an update.
- **A fixed list of folders:** `postgres`, `redis`, `minio`, `uploads` in `<root>/volumes`. Anything else in `volumes`, and a `STORAGE_LOCAL_PATH` elsewhere, stays.
- **Empty the folders, do not remove them.** The owner and mode survive, so the app can still write to `volumes/uploads` when root owns `volumes`.
- **Refuse a symbolic link** at `volumes` or at one of the folders, before the question and before Compose, and check again after `down -v`, because the question can stay open for a long time. A link inside a folder is removed as a link; its target stays.
- **The host first, a container second.** On `EACCES` or `EPERM` the data is deleted by `find` as root in a one-off `db` container that also mounts `<root>/volumes` at `/local-data`. The paths in it never come from the mounts of the `db` service, which a project may have moved.

## T1. Reset empties the project's local data folders

**Branch:** `claude/nice-tesla-g1bvoa` · Depends on: none · Status: in progress

Versions: core 0.99.5 -> 0.99.6 (`gato/modules/core.json`, then `gato state sync`), with the version literals in the release tests.

Seams:

- `scripts/lib/dev-local/local-data.ts` (new):
  - `localDataFolders(root: string): string[]`: the existing folders, relative to `root`, in the order postgres, redis, minio, uploads. Throws on a link or a file.
  - `emptyFolders(root: string, folders: string[]): Promise<"emptied" | "denied">`: uses `readdir` and `rm` imported by name from `node:fs/promises`.
- `scripts/lib/dev-local/run.ts`: `reset`. `DevLocalDeps` does not change.
- `CONTRIBUTING.md`, `README.md`: what `--reset` deletes.

### Behaviors

`<root>` is a temporary directory, the project is `gato-project-local`.

1. `localDataFolders`: no `volumes` -> `[]`; `volumes` with `uploads`, `postgres` and `meili` -> `["volumes/postgres", "volumes/uploads"]`; all four -> `["volumes/postgres", "volumes/redis", "volumes/minio", "volumes/uploads"]`.
2. `volumes` is a symbolic link to a folder -> throws `volumes is not a regular folder (a symbolic link or a file): --reset deletes only data inside the project. Remove it and run the command again.`; `volumes/postgres` is a link (to a folder outside, or a dangling one) or a file -> the same text starting with `volumes/postgres`. Each of the four names is checked.
3. `emptyFolders(root, ["volumes/postgres"])` with nested files, folders and dotfiles -> `"emptied"`; `volumes/postgres` exists and is empty; `volumes/redis` next to it keeps its file.
4. A link inside `volumes/postgres` to a folder outside, and one to a file outside -> the links are gone, the outside folder still has its file with its content.
5. `readdir` or `rm` fails with `EACCES` or `EPERM` -> `"denied"`; with another code (`EIO`) -> rejects with that error.
6. `--reset --yes` with data in `volumes/postgres` and `volumes/redis` -> Compose is called once, with `["-p", "gato-project-local", "down", "-v"]`; the data is still there during that call; both folders are empty after it; log `Deleted the local data in volumes/postgres, volumes/redis.`; exit 0.
7. The answer `n` -> exit 1, data kept, Compose not called.
8. `down -v` exits 1 -> exit 1, data kept, nothing logged, no other Compose call.
9. No `volumes` -> `down -v` only, exit 0, nothing logged.
10. `volumes/postgres` is a link to an outside folder -> the message of 2 as the error, exit 1, no question, Compose not called, the outside data kept. Also with `--yes`, and also when another folder (`volumes/redis`) is regular: its data stays too.
11. `"denied"` on the host with data in `volumes/postgres` and `volumes/uploads` -> the Compose calls are, in order: `down -v`; `["-p", "gato-project-local", "run", "--rm", "--no-deps", "-T", "--user", "0:0", "--entrypoint", "find", "-v", "<root>/volumes:/local-data", "db", "/local-data/postgres", "/local-data/uploads", "-mindepth", "1", "-delete"]`; `["-p", "gato-project-local", "down"]` (removes the network `run` made). The log is as in 6 with these folders; exit 0.
12. As 11, but `run` exits 1 -> `down` still runs last; error `Deleting the local data failed (see the output above). Delete the contents of volumes/postgres, volumes/uploads yourself.`; nothing logged; exit 1.
13. As 11, but the last `down` exits 1 -> exit 1; the data is reported as deleted.
14. `--down` with data -> data kept, Compose called once with `["-p", "gato-project-local", "down"]`.
15. Another host error (`EIO`) -> its message as the error, exit 1, no `run`.
16. `volumes/postgres` is a regular folder at the question and a link to an outside folder once `down -v` has run -> the message of 2 as the error, exit 1, the outside data and the data in `volumes/redis` kept, no other Compose call.

### Mutations to kill

- The folders are not emptied, or are emptied before `down -v` -> 6.
- A name dropped from or added to the list -> 1.
- The check of `volumes`, or of a folder, dropped; `lstat` replaced by `stat` -> 2, 10.
- The check moved after the question or after Compose -> 10.
- The second check dropped -> 16.
- The folder removed instead of emptied -> 3.
- A link followed while deleting -> 4.
- `EPERM` or `EACCES` not handled; every error treated as denied -> 5, 15.
- The exit code of `down -v` ignored -> 8.
- The exit code of `run` or of the last `down` ignored, or the last `down` skipped -> 12, 13.
- `--down` also deletes -> 14.

Gates: `npm run verify`; `npm run test:mutation:task -- scripts/lib/dev-local/local-data.ts,scripts/lib/dev-local/run.ts`; the `gato-code-review` skill; `npx tsx scripts/gato/verify-assembled.ts`; with Docker: `--reset --yes` as root and as a normal user on Linux, a table made before is gone, a link is refused.
