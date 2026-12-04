# shellcheck shell=bash
# Shared helpers of the update-from-previous-release job (.github/workflows/gatojs.yml).
# Repository-only: scripts/gato/** is in gatoOnly. Source it, do not run it.

: "${RUNNER_TEMP:?RUNNER_TEMP is not set}"
: "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is not set}"

export OLD_PROJECT="$RUNNER_TEMP/old"
export SOURCE="$RUNNER_TEMP/source"
export PREVIOUS_SOURCE="$RUNNER_TEMP/previous"

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# The release after the checked-out one: the version the old project is moved to.
next_version() {
  node -p "const [major, minor] = require(process.argv[1]).version.split('.'); major + '.' + (Number(minor) + 1) + '.0'" \
    "$GITHUB_WORKSPACE/gato/gato.json"
}
