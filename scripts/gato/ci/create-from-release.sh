#!/usr/bin/env bash
# The released-gatojs job (.github/workflows/packages.yml): the packages of the checkout create a project
# from the newest released GatoJS. npm serves that pair while a release waits for the packages (ADR-119).
# Repository-only: scripts/gato/** is in gatoOnly.
# Both packages come from local tarballs. The registry is asked only for their dependencies and, by
# create-gato-app itself, to complete the project's lockfile, which may fail without failing the run.
# Usage: create-from-release.sh <checkout>
set -euo pipefail

checkout=$(cd "${1:?usage: create-from-release.sh <checkout>}" && pwd)
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

newest_release_tag() {
  git -C "$checkout" tag --merged HEAD --list 'v[0-9]*' --sort=-v:refname |
    grep -xE 'v[0-9]+\.[0-9]+\.[0-9]+' |
    head -n 1
}

version_of() {
  node -p "require(process.argv[1]).version" "$checkout/packages/$1/package.json"
}

pack() {
  (cd "$checkout/packages/$1" && npm pack --silent --pack-destination "$work_dir/pack" >/dev/null)
}

tag=$(newest_release_tag) || true
[ -n "$tag" ] || fail "no release tag is reachable; the checkout needs fetch-depth: 0"
release="${tag#v}"
cli_version=$(version_of gato-cli)
creator_version=$(version_of create-gato-app)

mkdir "$work_dir/pack" "$work_dir/prefix" "$work_dir/source"
pack gato-cli
pack create-gato-app
(
  cd "$work_dir/prefix"
  npm init -y >/dev/null
  npm install --no-audit --no-fund \
    "$work_dir/pack/gato-cli-$cli_version.tgz" "$work_dir/pack/create-gato-app-$creator_version.tgz"
)

git -C "$checkout" archive "$tag" | tar -x -C "$work_dir/source"
# the CLI lists the GatoJS files with git ls-files; -f keeps tracked files that .gitignore matches
git -C "$work_dir/source" init -q
git -C "$work_dir/source" add -A -f

project="$work_dir/project"
"$work_dir/prefix/node_modules/.bin/create-gato-app" "$project" \
  --source "$work_dir/source" --yes --skip-install --no-git

created=$(node -p "require(process.argv[1]).gatoVersion" "$project/.gato/state.json")
[ "$created" = "$release" ] || fail "the project has GatoJS $created, expected GatoJS $release"
cli_range=$(node -p "require(process.argv[1]).devDependencies?.['gato-cli']" "$project/package.json")
[ "$cli_range" = "^$cli_version" ] ||
  fail "the project asks for gato-cli $cli_range, expected ^$cli_version"

echo "create-gato-app $creator_version creates GatoJS $release"
