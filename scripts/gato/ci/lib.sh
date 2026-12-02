# shellcheck shell=bash
# Shared helpers of the old-clis-stop and migrate-0-59 jobs (.github/workflows/gatojs.yml).
# Repository-only: scripts/gato/** is in gatoOnly. Source it, do not run it.

: "${RUNNER_TEMP:?RUNNER_TEMP is not set}"
: "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is not set}"

export OLD_PROJECT="$RUNNER_TEMP/old"
export SOURCE="$RUNNER_TEMP/source"
export GATO_REPO="https://github.com/webamigos/gatojs.git"

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# The release after the checked-out one: the version the old project is moved to.
next_version() {
  node -p "const [major, minor] = require(process.argv[1]).version.split('.'); major + '.' + (Number(minor) + 1) + '.0'" \
    "$GITHUB_WORKSPACE/gato/gato.json"
}

# Runs a command, prints its output, fails when it exits 0. The output lands in $1.
expect_failure() {
  local log="$1"
  shift
  local status=0
  "$@" >"$log" 2>&1 || status=$?
  cat "$log"
  [ "$status" -ne 0 ] || fail "expected a non-zero exit from: $*"
}

assert_contains() {
  grep -qF -- "$2" "$1" || fail "output does not contain: $2"
}

assert_not_contains() {
  if grep -qF -- "$2" "$1"; then
    fail "output contains: $2"
  fi
}

assert_absent() {
  [ ! -e "$1" ] || fail "$1 exists"
}

assert_clean_tree() {
  local changes
  changes="$(git -C "$1" status --porcelain)"
  [ -z "$changes" ] || fail "git status --porcelain in $1 is not empty: $changes"
}
