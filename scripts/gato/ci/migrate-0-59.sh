#!/usr/bin/env bash
# The migrate-0-59 job: the checked-out CLI moves a GatoJS 0.59 project (built by
# old-clis.sh prepare-old-project) to the .gato/ layout of <next>. Spec 11.3.
set -euo pipefail
# shellcheck source=scripts/gato/ci/lib.sh
. "$(dirname "$0")/lib.sh"

LEFTOVERS_HEADER="These files still mention the .wa/ layout; update them by hand:"

run_update() {
  node "$1" update "$(next_version)" \
    --from-source "$SOURCE" --source "$GATO_REPO" --no-install
}

leftovers() {
  awk -v header="$LEFTOVERS_HEADER" '
    $0 == header { listing = 1; next }
    listing && /^  / { sub(/^  /, ""); print; next }
    { listing = 0 }
  ' "$1"
}

assert_ignored() {
  local path="$1" pattern="$2" match
  git -C "$OLD_PROJECT" check-ignore -q --no-index "$path" || fail "$path is not ignored"
  match="$(git -C "$OLD_PROJECT" check-ignore -v --no-index "$path" | cut -f1 | sed 's/^[^:]*:[0-9]*://')"
  [ "$match" = "$pattern" ] || fail "$path is ignored by $match, expected $pattern"
}

assert_tracked() {
  if git -C "$OLD_PROJECT" check-ignore -q --no-index "$1"; then
    fail "$1 is ignored"
  fi
}

migrate() {
  local log="$RUNNER_TEMP/migrate.log"
  (cd "$OLD_PROJECT" && run_update "$SOURCE/.gato/bin/gato.mjs") >"$log" 2>&1 || {
    cat "$log"
    fail "update exited non-zero"
  }
  cat "$log"

  [ "$(node -p "require(process.argv[1]).gatoFormat" "$OLD_PROJECT/.gato/state.json")" = "13" ] ||
    fail ".gato/state.json has no gatoFormat 13"
  assert_absent "$OLD_PROJECT/.wa"
  assert_absent "$OLD_PROJECT/kit"

  assert_ignored .gato/phase "/.gato/*"
  assert_ignored .gato/tmp/x "/.gato/*"
  assert_ignored .gato/bin/other.js "/.gato/bin/*"
  assert_tracked .gato/state.json
  assert_tracked .gato/bin/gato.mjs

  # README.md is a seed file: update never rewrites it, so the leftover scan names it and
  # the project's owner edits it by hand. Anything else on the list is a file GatoJS ships.
  [ "$(leftovers "$log")" = "README.md" ] ||
    fail "the leftover scan must list README.md only, got: $(leftovers "$log" | tr '\n' ' ')"
}

edit_readme_by_hand() {
  sed -i.bak \
    -e 's#npm run wa #npm run gato #g' \
    -e 's#\.wa/kit\.json#.gato/state.json#g' \
    -e 's#wa generate#gato generate#g' \
    -e 's#wa:modules:#gato:modules:#g' \
    "$OLD_PROJECT/README.md"
  rm "$OLD_PROJECT/README.md.bak"
  if grep -nE '\.wa/|npm run (--silent )?wa\b|wa:[a-z-]+:(start|end)' "$OLD_PROJECT/README.md"; then
    fail "README.md still mentions the .wa/ layout"
  fi
}

commit() {
  git -C "$OLD_PROJECT" add -A
  git -C "$OLD_PROJECT" commit -q --no-verify -m "$1"
}

# package.json now asks for the checkout's gato-cli version, which npm may not have yet:
# install the packed checkout instead, then restore package.json.
install() {
  local tarball
  mkdir -p "$RUNNER_TEMP/pack"
  (cd "$GITHUB_WORKSPACE/packages/gato-cli" && npm pack --silent --pack-destination "$RUNNER_TEMP/pack" >/dev/null)
  tarball="$(ls "$RUNNER_TEMP"/pack/gato-cli-*.tgz)"
  (
    cd "$OLD_PROJECT"
    npm pkg set "devDependencies.gato-cli=file:$tarball"
    npm install --no-audit --no-fund
    git checkout -- package.json
  )
  commit "chore: install dependencies"
}

doctor() {
  local log="$RUNNER_TEMP/doctor.log"
  (cd "$OLD_PROJECT" && npm run --silent gato -- doctor --files) >"$log" 2>&1 || {
    cat "$log"
    fail "doctor --files exited non-zero"
  }
  cat "$log"
  assert_contains "$log" "GatoJS files: no changes"
}

update_again() {
  local log="$RUNNER_TEMP/update-again.log" next
  next="$(next_version)"
  (cd "$OLD_PROJECT" && run_update .gato/bin/gato.mjs) >"$log" 2>&1 || {
    cat "$log"
    fail "the second update exited non-zero"
  }
  cat "$log"
  assert_contains "$log" "Project is already on GatoJS $next"
  assert_clean_tree "$OLD_PROJECT"
}

case "${1:-}" in
  migrate) migrate ;;
  edit-readme-by-hand) edit_readme_by_hand && commit "docs: move the readme to the gato names" ;;
  commit) commit "chore: migrate to the .gato/ layout" ;;
  install) install ;;
  doctor) doctor ;;
  update-again) update_again ;;
  *) fail "usage: migrate-0-59.sh migrate|edit-readme-by-hand|commit|install|doctor|update-again" ;;
esac
