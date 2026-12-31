# `create-gato-app` in a freshly cloned repository

A common start is a new repository on GitHub, `git clone`, and then the wizard in that folder. Today it stops: `Directory … exists and is not empty`, because of `.git`. One task, one pull request, two packages: `gato-cli` and `create-gato-app`.

## Decisions

1. **A freshly cloned repository counts as empty.** That is a folder with `.git` and nothing else, or only with the files that GitHub offers for a new repository: `README.md`, `LICENSE`, `.gitignore`. The second case needs all of them committed and unchanged (`git status --porcelain --ignored` is empty), so git keeps every version that the project replaces.
2. **`README.md` and `.gitignore` are replaced** by those of the project, `LICENSE` stays. The wizard says which files it replaced.
3. Any other file, or one of these three not committed or changed, stops the wizard before it writes anything. The message names the files.
4. **The repository of the user stays:** no `git init`, the remote and the branch do not change, nothing is pushed. The project becomes one new commit on the present branch, as in a new folder.
5. **Nothing ever deletes `.git`** of the user: neither a cancelled run, nor a failed one, nor the clean-up of `gato-cli create`. The clean-up also brings the replaced files back.
6. `.git` may be a folder or a file (a linked worktree). A `.git` that git cannot read stops the wizard.
7. The name of the project comes from the folder, as today. `create-gato-app .` works.
8. `--no-git`: the folder is accepted, no commit.

## Behaviors

1. `.git` without commits, `--yes` → exit code 0, one commit with the message of a new project, the remote `origin` and the name of the branch are unchanged.
2. `.git` with one commit of `README.md`, `LICENSE` and `.gitignore` → exit code 0, two commits, `README.md` and `.gitignore` are those of the project, `LICENSE` is unchanged, the output names `README.md, .gitignore`.
3. As in 2, but `README.md` has a change that is not committed → exit code 1, nothing is written, the change stays.
4. `.git` and `index.html` (committed) → exit code 1, `Directory <dir> exists and is not empty (index.html); choose another name or empty it.`
5. A folder without `.git` and with `README.md` → exit code 1 as in 4. An empty or a missing folder → as today.
6. More than three other files → the first three by name and `and <n> more`; `.git` is never named.
7. Ctrl+C during the installation, or a failure that cleans up → the files of the run are gone, `.git` with its remote and history stays, and in case 2 the three files have their committed content.
8. `.git` is a file (a linked worktree) → accepted, the file is unchanged.
9. `--no-git` → accepted, no new commit.
10. The question about the folder in the terminal follows the same rule as `<dir>`.
11. `gato create` follows the same rule in all these cases.
12. A repository in a folder of another repository keeps the rules of "Inside an existing repository": a folder with its own `.git` is its own repository.

## Decided after the tests

1. `git status` has to be empty also when `.git` is alone in the folder: a clone whose committed files are missing (deleted, or `--no-checkout`) is refused like in behavior 3, and the message names the missing files. Otherwise the first commit would delete them.
2. A stopped run that keeps the project (Docker has started) never tells the user to delete a folder that had its own `.git`. The message for a clone: `Stopped. The partly created project is in <dir>; remove everything there except .git, then run git reset --hard there before running create-gato-app again.`, then the hint about Docker as today. The reset brings the committed files back and empties the index; without it point 1 would refuse the next run.
3. `core.hooksPath` that the installation wrote may stay in `.git/config` after Ctrl+C: git ignores a missing folder.
4. Changes hidden from git with `assume-unchanged` or `skip-worktree` are not looked for.
5. A clone in a folder of an npm workspace of another project keeps today's check of the workspace and its message.
6. The folder question refuses in the prompt or right after it, before the next question.

## Versions

`gato-cli` and `create-gato-app`: minor. `create-gato-app` needs the new `gato-cli`, so it is released after it.
