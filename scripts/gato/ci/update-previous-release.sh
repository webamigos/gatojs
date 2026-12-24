#!/usr/bin/env bash
# The update-from-previous-release job: a project created from the previous release's tree is
# moved to the checked-out tree by the checked-out CLI. Everything comes from the checkout
# (tags included) and git archive; no published package and no GitHub access.
set -euo pipefail
# shellcheck source=scripts/gato/ci/lib.sh
. "$(dirname "$0")/lib.sh"

previous_tag() {
  local tag
  tag="$(
    git -C "$GITHUB_WORKSPACE" tag --merged HEAD --list 'v[0-9]*' --sort=-v:refname |
      grep -xE 'v[0-9]+\.[0-9]+\.[0-9]+' |
      grep -vxFf <(git -C "$GITHUB_WORKSPACE" tag --points-at HEAD) |
      head -n 1
  )" || true
  [ -n "$tag" ] || fail "no release tag older than HEAD is reachable; the checkout needs fetch-depth: 0"
  echo "$tag"
}

commit_project() {
  git -C "$OLD_PROJECT" add -A
  git -C "$OLD_PROJECT" commit -q --no-verify -m "$1"
}

prepare() {
  local tag next
  tag="$(previous_tag)"
  next="$(next_version)"

  mkdir -p "$PREVIOUS_SOURCE"
  git -C "$GITHUB_WORKSPACE" archive "$tag" | tar -x -C "$PREVIOUS_SOURCE"
  # the CLI lists the kit's files with git ls-files, so the unpacked tree must be a repository
  git -C "$PREVIOUS_SOURCE" init -q
  git -C "$PREVIOUS_SOURCE" add -A
  node "$PREVIOUS_SOURCE/.gato/bin/gato.mjs" create "$OLD_PROJECT" \
    --source "$PREVIOUS_SOURCE" --yes --no-install --no-git
  git -C "$OLD_PROJECT" init -q
  commit_project "chore: gatojs ${tag#v}"

  git clone -q "$GITHUB_WORKSPACE" "$SOURCE"
  (cd "$SOURCE" && node gato/release/set-gato-version.mjs "$next")
  git -C "$SOURCE" commit -q --no-verify -am "chore(release): $next"
  # main may have released v$next while this branch was behind: replace it in the clone only
  git -C "$SOURCE" tag -f "v$next"
  echo "Project from $tag in $OLD_PROJECT, source in $SOURCE tagged v$next"
}

update() {
  local next
  next="$(next_version)"
  (
    cd "$OLD_PROJECT"
    node "$SOURCE/.gato/bin/gato.mjs" update "$next" \
      --from-source "$SOURCE" --source "$SOURCE" --no-install
  )
  commit_project "chore: update to gatojs $next"
}

# The update asks for the gato-cli version of $SOURCE, which npm gets only after the release:
# install that CLI from a local package, without the scripts npm would run for a file: dependency.
use_cli_of_source() {
  local package="$RUNNER_TEMP/gato-cli"
  mkdir -p "$package/dist"
  cp "$SOURCE/packages/gato-cli/package.json" "$package/package.json"
  cp "$SOURCE/.gato/bin/gato.mjs" "$package/dist/gato.mjs"
  chmod +x "$package/dist/gato.mjs"
  (cd "$package" && npm pkg delete scripts devDependencies)
  (cd "$OLD_PROJECT" && npm pkg set "devDependencies.gato-cli=file:$package")
}

verify() {
  use_cli_of_source
  (
    cd "$OLD_PROJECT"
    npm install --no-audit --no-fund
  )
  commit_project "chore: install dependencies"
  (
    cd "$OLD_PROJECT"
    npm run gato -- generate
    test -z "$(git status --porcelain)" || { git status --porcelain >&2; fail "generate changed the project: see the files above"; }
    npm run gato -- doctor --files
    npm run typecheck
  )
}

case "${1:-}" in
  prepare) prepare ;;
  update) update ;;
  verify) verify ;;
  *) fail "usage: update-previous-release.sh prepare|update|verify" ;;
esac
