# `create-gato-app` in a freshly cloned repository

A common start is an empty repository on GitHub, `git clone`, and then the wizard in that folder. Today it stops: `Directory … exists and is not empty`, because of `.git`. One task, one pull request, two packages: `gato-cli` and `create-gato-app`.

## Decisions

1. **A folder with only `.git` counts as empty.** Nothing else does: a `README.md` or a `LICENSE` made by GitHub still stops the wizard, because it could overwrite the file. The message then names the files.
2. **The repository of the user stays.** No `git init`. The first commit is made as in a new folder, but only when the repository has no commit yet and its index is empty; otherwise the files are left to the user, with a sentence in the next steps.
3. **Nothing ever deletes `.git`** of the user: neither a cancelled run, nor a failed one, nor the clean-up of `gato-cli create`.
4. `.git` may be a folder or a file (a linked worktree, a submodule).
5. The name of the project comes from the folder, as today. `create-gato-app .` works.
6. `--no-git`: no commit. The folder is still accepted.

## Behaviors

1. A folder with only `.git` without commits, `--yes` → exit code 0, the project is there, one commit with the message of a new project, the remote `origin` and the branch name are unchanged.
2. The same with a commit in the history (a commit without files) → the project is there, no new commit, the next steps say to commit.
3. A folder with `.git` and `README.md` → exit code 1, `Directory <dir> exists and is not empty (README.md); choose another name or empty it.`, nothing is written.
4. A folder without `.git` and with a file → as in 3. An empty or a missing folder → as today.
5. More than three files → the first three by name and `and <n> more`; `.git` is never named.
6. Ctrl+C during the installation, or a failure that cleans up → the files of the run are gone, `.git` with its remote and history stays.
7. `.git` is a file (a linked worktree) → accepted, and the file is unchanged.
8. `--no-git` → accepted, no commit.
9. The question about the folder in the terminal follows the same rule as `<dir>`.
10. `gato create` in a folder with only `.git` → works; with another file → the error of today.

## Versions

`gato-cli` and `create-gato-app`: minor. `create-gato-app` needs the new `gato-cli`, so it is released after it.
