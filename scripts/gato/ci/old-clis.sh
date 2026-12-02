#!/usr/bin/env bash
# The old-clis-stop job: published CLIs against the checked-out tree, which carries the
# compatibility stubs (kit/kit.json, kit/modules/*.json, .wa/bin/wa.mjs). Spec 11.3.
# Project names are app-a, app-b, app-c: the old CLIs reject names shorter than two characters.
set -euo pipefail
# shellcheck source=scripts/gato/ci/lib.sh
. "$(dirname "$0")/lib.sh"

gato_cli_0_20_create() {
  local dir="$RUNNER_TEMP/app-a"
  expect_failure "$RUNNER_TEMP/app-a.log" \
    npx -y gato-cli@0.20.0 create "$dir" --kit "$GITHUB_WORKSPACE" --yes --no-install --no-git
  assert_contains "$RUNNER_TEMP/app-a.log" "This project uses kit format 13"
  assert_absent "$dir"
}

create_gato_app_0_3_19() {
  local dir="$RUNNER_TEMP/app-b"
  expect_failure "$RUNNER_TEMP/app-b.log" \
    npx -y create-gato-app@0.3.19 "$dir" --kit "$GITHUB_WORKSPACE" --yes --skip-install --no-git \
    --modules audit-logs,api-keys
  assert_contains "$RUNNER_TEMP/app-b.log" "Assembling the project failed"
  assert_contains "$RUNNER_TEMP/app-b.log" "This project uses kit format 13"
  assert_absent "$dir"
}

# create-gato-app 0.1.2 runs gato-cli 0.2.3, which has no format check: the stub's kitOnly ["**"]
# makes it assemble nothing, and it removes the directory when package.json is missing.
create_gato_app_0_1_2() {
  local dir="$RUNNER_TEMP/app-c"
  expect_failure "$RUNNER_TEMP/app-c.log" \
    npx -y create-gato-app@0.1.2 "$dir" --kit "$GITHUB_WORKSPACE" --yes --skip-install --no-git
  if [ -e "$dir" ] && [ -n "$(ls -A "$dir")" ]; then
    fail "$dir is left with files"
  fi
}

# A GatoJS 0.59 project, committed, and a local source whose tag v<next> the old CLI can clone.
prepare_old_project() {
  local next
  next="$(next_version)"
  npx -y create-gato-app@0.3.19 "$OLD_PROJECT" --kit-version 0.59.0 --yes --skip-install --no-git
  git -C "$OLD_PROJECT" init -q
  git -C "$OLD_PROJECT" add -A
  git -C "$OLD_PROJECT" commit -q --no-verify -m "chore: gatojs 0.59.0"

  git clone -q "$GITHUB_WORKSPACE" "$SOURCE"
  (cd "$SOURCE" && node gato/release/set-gato-version.mjs "$next")
  git -C "$SOURCE" commit -q --no-verify -am "chore(release): $next"
  git -C "$SOURCE" tag "v$next"
  echo "Old project in $OLD_PROJECT, source in $SOURCE tagged v$next"
}

old_project_update() {
  local next
  next="$(next_version)"
  (
    cd "$OLD_PROJECT"
    expect_failure "$RUNNER_TEMP/old-update.log" npm run wa -- update "$next" --kit "$SOURCE" --no-install
  )
  assert_contains "$RUNNER_TEMP/old-update.log" "moved to the .gato/ layout"
  assert_clean_tree "$OLD_PROJECT"
}

case "${1:-}" in
  gato-cli-0.20.0) gato_cli_0_20_create ;;
  create-gato-app-0.3.19) create_gato_app_0_3_19 ;;
  create-gato-app-0.1.2) create_gato_app_0_1_2 ;;
  prepare-old-project) prepare_old_project ;;
  old-project-update) old_project_update ;;
  *) fail "usage: old-clis.sh gato-cli-0.20.0|create-gato-app-0.3.19|create-gato-app-0.1.2|prepare-old-project|old-project-update" ;;
esac
