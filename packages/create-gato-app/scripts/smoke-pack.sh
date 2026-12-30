#!/usr/bin/env bash
set -euo pipefail

# Packs gato-cli and create-gato-app, installs both tarballs into an empty prefix and creates
# projects from a local GatoJS checkout with the packed gato-cli. The tarballs under test are local;
# projects without --cli-source look gato-cli up in the npm registry to complete their lockfile.
# Usage: scripts/smoke-pack.sh <gatojs-checkout> [extra create-gato-app flags]
# The first project is created with free ports set in the shell: .env has to hold them, with the URLs that use them.
# Without SMOKE_INSTALL it checks generated secrets, COMPOSE_PROJECT_NAME, storage and mail answers in .env,
# and that npm ci accepts the lockfile of --skip-install projects (a dry run; the project with gato-cli from
# the registry only when this version is published). It also creates a project inside an existing repository: root
# workflows, no nested repository, no new commit, files hidden by the repository's .gitignore, a second project, and a
# home folder that is a repository.
# SMOKE_INSTALL=1 lets the wizard install one project with --skip-docker (one clean commit, next steps that start Docker), checks the
# projects' gato-cli, installs the project inside a repository (its git hooks become the repository's, unless the repository
# has its own), checks the .env of the default and the --mail-provider console projects with
# checkEnv, and runs the wizard against a busy DB_PORT set in the shell env (exit 1, port report, port not saved, no containers).

kit_dir=$(cd "${1:?usage: smoke-pack.sh <gatojs-checkout>}" && pwd)
shift
packages_dir="$kit_dir/packages"
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT

if ! git config user.name >/dev/null 2>&1; then
  export GIT_AUTHOR_NAME="GatoJS smoke" GIT_COMMITTER_NAME="GatoJS smoke"
fi
if ! git config user.email >/dev/null 2>&1; then
  export GIT_AUTHOR_EMAIL="smoke@gatojs.invalid" GIT_COMMITTER_EMAIL="smoke@gatojs.invalid"
fi

fail() {
  echo "smoke test failed: $*" >&2
  exit 1
}

version_of() {
  node -p "require('$packages_dir/$1/package.json').version"
}

gato_version=$(version_of gato-cli)
creator_version=$(version_of create-gato-app)
pinned=$(node -p "require('$packages_dir/create-gato-app/package.json').dependencies['gato-cli']")
[ "$pinned" = "$gato_version" ] ||
  fail "create-gato-app pins gato-cli $pinned, the workspace has $gato_version"

mkdir -p "$work_dir/pack"
(cd "$packages_dir/gato-cli" && npm pack --silent --pack-destination "$work_dir/pack" >/dev/null)
(cd "$packages_dir/create-gato-app" && npm pack --silent --pack-destination "$work_dir/pack" >/dev/null)
gato_tarball="$work_dir/pack/gato-cli-$gato_version.tgz"
creator_tarball="$work_dir/pack/create-gato-app-$creator_version.tgz"
test -f "$gato_tarball" || fail "missing $gato_tarball"
test -f "$creator_tarball" || fail "missing $creator_tarball"

expected_files=$'package/LICENSE\npackage/NOTICE\npackage/README.md\npackage/dist/gato.mjs\npackage/package.json'
actual_files=$(tar -tzf "$gato_tarball" | LC_ALL=C sort)
[ "$actual_files" = "$expected_files" ] ||
  fail "gato-cli tarball holds unexpected files:"$'\n'"$actual_files"
if tar -tzf "$creator_tarball" | grep -q '__tests__'; then
  fail "the create-gato-app tarball contains tests"
fi

mkdir -p "$work_dir/prefix"
(cd "$work_dir/prefix" && npm init -y >/dev/null &&
  npm install --no-audit --no-fund --silent "$gato_tarball" "$creator_tarball")
bin_dir="$work_dir/prefix/node_modules/.bin"
gato="$bin_dir/gato"
creator="$bin_dir/create-gato-app"

[ "$("$gato" --version)" = "$gato_version" ] || fail "gato --version is not $gato_version"
[ "$("$creator" --version)" = "$creator_version" ] ||
  fail "create-gato-app --version is not $creator_version"
if "$gato" nope >/dev/null 2>&1; then
  fail "gato accepted an unknown command"
fi
if "$creator" "$work_dir/refused" --yes --nope >/dev/null 2>&1; then
  fail "create-gato-app accepted an unknown flag"
fi
[ ! -e "$work_dir/refused" ] || fail "a refused run created the project directory"

dependency_of() {
  node -p "require('$1/package.json').devDependencies['gato-cli'] ?? 'missing'"
}

env_value() {
  sed -n "s/^$2=//p" "$1/.env"
}

assert_env() {
  local value
  value=$(env_value "$1" "$2")
  [[ "$value" =~ $3 ]] || fail "$2 in $1/.env is \"$value\", expected $3"
}

assert_npm_ci() {
  (cd "$1" && npm ci --dry-run --ignore-scripts --no-audit --no-fund) >"$work_dir/ci.log" 2>&1 ||
    fail "npm ci rejects the lockfile of $1:"$'\n'"$(cat "$work_dir/ci.log")"
}

assert_env_once() {
  assert_env "$1" "$2" "$3"
  [ "$(grep -c "^$2=" "$1/.env")" = "1" ] || fail "$1/.env has more than one $2 line"
}

assert_step() {
  grep -Fxq "  $2" "$1" || fail "next steps miss \"$2\":"$'\n'"$(cat "$1")"
}

read -r app_port db_port mail_ui_port mail_smtp_port redis_port < <(node -e '
  const { createServer } = require("node:net");
  const listen = () => new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => resolve(server));
  });
  Promise.all(Array.from({ length: 5 }, listen)).then((servers) => {
    console.log(servers.map((server) => server.address().port).join(" "));
    servers.forEach((server) => server.close());
  });
')

create_with_shell_ports() {
  PORT="$app_port" DB_PORT="$db_port" MAILPIT_UI_PORT="$mail_ui_port" MAILPIT_SMTP_PORT="$mail_smtp_port" \
    REDIS_PORT="$redis_port" "$creator" "$@"
}

app="$work_dir/smoke-app"
if [ "${SMOKE_INSTALL:-0}" = "1" ]; then
  create_with_shell_ports "$app" --source "$kit_dir" --yes --skip-docker --cli-source "$gato_tarball" "$@" | tee "$work_dir/app.log"
  test -d "$app/node_modules" || fail "the wizard did not run npm install"
  [ "$(git -C "$app" rev-list --count HEAD)" = "1" ] || fail "the project does not have exactly one commit"
  [ -z "$(git -C "$app" status --porcelain)" ] ||
    fail "the tree is dirty after the first commit:"$'\n'"$(git -C "$app" status --porcelain)"
  assert_step "$work_dir/app.log" "docker compose up -d --wait"
  if [ -d "$app/src/features/jobs" ]; then
    assert_step "$work_dir/app.log" "Your own PostgreSQL and Redis instead: set DATABASE_URL and REDIS_URL in .env, and leave out docker compose."
    assert_step "$work_dir/app.log" "The jobs worker, in a second terminal: npm run worker:dev"
  else
    assert_step "$work_dir/app.log" "Your own PostgreSQL instead: set DATABASE_URL in .env, and leave out docker compose."
    if grep -q "worker:dev" "$work_dir/app.log"; then
      fail "next steps of a project without jobs name the jobs worker"
    fi
  fi
  assert_step "$work_dir/app.log" "Open http://localhost:$app_port"
  grep -q "Saved in .env from your shell: PORT=$app_port, DB_PORT=$db_port, " "$work_dir/app.log" ||
    fail "the output does not say that the ports of the shell were saved"
  if grep -q "npm install$" "$work_dir/app.log"; then
    fail "next steps list npm install although the wizard ran it"
  fi
else
  create_with_shell_ports "$app" --source "$kit_dir" --yes --skip-install --no-git --cli-source "$gato_tarball" "$@"
fi
test -f "$app/.gato/state.json" || fail "no .gato/state.json in the project"
assert_env "$app" BETTER_AUTH_SECRET '^[A-Za-z0-9_-]{43}$'
assert_env "$app" COMPOSE_PROJECT_NAME '^smoke-app-[a-z0-9]{6}$'
assert_env_once "$app" PORT "^$app_port\$"
assert_env_once "$app" APP_URL "^http://localhost:$app_port\$"
assert_env_once "$app" DB_PORT "^$db_port\$"
assert_env_once "$app" DATABASE_URL "@localhost:$db_port/smoke_app\$"
assert_env_once "$app" MAILPIT_UI_PORT "^$mail_ui_port\$"
assert_env_once "$app" MAILPIT_SMTP_PORT "^$mail_smtp_port\$"
if [ -d "$app/src/features/jobs" ]; then
  assert_env_once "$app" REDIS_PORT "^$redis_port\$"
  assert_env_once "$app" REDIS_URL "^redis://localhost:$redis_port\$"
fi

secrets_app="$work_dir/secrets-app"
"$creator" "$secrets_app" --source "$kit_dir" --yes --skip-install --no-git --modules api-keys,uploads \
  --storage s3 --s3-endpoint https://s3.example.com --s3-access-key-id SMOKEKEY --s3-secret-access-key smoke/secret+1 \
  >/dev/null
assert_env "$secrets_app" API_KEY_PEPPER '^[A-Za-z0-9_-]{43}$'
assert_env "$secrets_app" COMPOSE_PROJECT_NAME '^secrets-app-[a-z0-9]{6}$'
assert_env "$secrets_app" STORAGE_PROVIDER '^s3$'
assert_env "$secrets_app" S3_ENDPOINT '^https://s3\.example\.com$'
assert_env "$secrets_app" S3_ACCESS_KEY_ID '^SMOKEKEY$'
assert_env "$secrets_app" S3_SECRET_ACCESS_KEY '^smoke/secret\+1$'
assert_env_once "$app" SMTP_URL "^smtp://localhost:$mail_smtp_port\$"
assert_env "$app" MAIL_PROVIDER '^$'

mail_app="$work_dir/mail-app"
"$creator" "$mail_app" --source "$kit_dir" --yes --skip-install --no-git --cli-source "$gato_tarball" \
  --mail-provider console "$@" >/dev/null
assert_env "$mail_app" MAIL_PROVIDER '^console$'
assert_env "$mail_app" SMTP_URL '^$'
[ "$(grep -c '^SMTP_URL=' "$mail_app/.env")" = "1" ] || fail "$mail_app/.env has more than one SMTP_URL line"
assert_npm_ci "$mail_app"

new_repository() {
  mkdir -p "$1"
  git -C "$1" init -q
  git -C "$1" -c commit.gpgsign=false commit -q --no-verify --allow-empty -m "existing commit"
}

create_in_repository() {
  "$creator" "$1" --source "$kit_dir" --yes --cli-source "$gato_tarball" "${@:2}" >"$work_dir/nested.log" 2>&1 ||
    fail "create-gato-app failed in $1:"$'\n'"$(cat "$work_dir/nested.log")"
}

host_repo="$work_dir/acme"
nested_app="$host_repo/frontend"
new_repository "$host_repo"
host_head=$(git -C "$host_repo" rev-parse HEAD)
nested_flags=(--skip-install)
if [ "${SMOKE_INSTALL:-0}" = "1" ]; then
  nested_flags=(--skip-docker)
fi
create_in_repository "$nested_app" "${nested_flags[@]}" "$@"
[ "$(node -p "require('$nested_app/package.json').name")" = "acme" ] ||
  fail "the project inside a repository is not named after the repository"
[ "$(node -p "require('$nested_app/.gato/state.json').repositoryPath")" = "frontend" ] ||
  fail "the project inside a repository has no repositoryPath \"frontend\""
test -f "$host_repo/.github/workflows/gato-ci.yml" || fail "no gato-ci.yml in the repository root"
[ ! -e "$nested_app/.git" ] || fail "the project inside a repository has its own .git"
[ "$(git -C "$host_repo" rev-parse HEAD)" = "$host_head" ] || fail "the wizard committed to the existing repository"
[ -z "$(git -C "$host_repo" diff --cached --name-only)" ] || fail "the wizard staged files in the existing repository"
host_root=$(git -C "$host_repo" rev-parse --show-toplevel)
assert_step "$work_dir/nested.log" "The project is in frontend/ of the repository at $host_root. Review and commit it there."
grep -Fq "  Agent sessions started in $host_root need the hooks of the project: " "$work_dir/nested.log" ||
  fail "next steps miss the hooks for agent sessions in the repository root"
if grep -q "git add -A" "$work_dir/nested.log"; then
  fail "next steps inside a repository propose git add -A"
fi
if grep -q "ignored by git" "$work_dir/nested.log"; then
  fail "next steps name ignored files in a repository without ignore rules"
fi
if [ "${SMOKE_INSTALL:-0}" = "1" ]; then
  [ "$(git -C "$host_repo" config --local core.hooksPath)" = "frontend/.husky/_" ] ||
    fail "core.hooksPath of the existing repository is not frontend/.husky/_"

  hooked_repo="$work_dir/hooked"
  new_repository "$hooked_repo"
  mkdir -p "$hooked_repo/.git/hooks"
  printf '#!/bin/sh\n' >"$hooked_repo/.git/hooks/pre-commit"
  chmod +x "$hooked_repo/.git/hooks/pre-commit"
  create_in_repository "$hooked_repo/frontend" --skip-docker "$@"
  test -d "$hooked_repo/frontend/node_modules" || fail "the wizard did not run npm install in $hooked_repo/frontend"
  if git -C "$hooked_repo" config --local core.hooksPath; then
    fail "core.hooksPath replaced the repository's own git hooks"
  fi
  grep -q "Warning: Git hooks are not installed" "$work_dir/nested.log" ||
    fail "the wizard does not say that its git hooks are not installed"
fi

shared_repo="$work_dir/shared"
new_repository "$shared_repo"
echo "lib/" >"$shared_repo/.gitignore"
create_in_repository "$shared_repo/web" --skip-install "$@"
grep -Eq "^  [0-9]+ files of the project are ignored by git, for example web/.* \(\.gitignore:1: lib/\)\. " "$work_dir/nested.log" ||
  fail "next steps miss the files hidden by lib/ in the root .gitignore:"$'\n'"$(cat "$work_dir/nested.log")"
create_in_repository "$shared_repo/admin" --skip-install --name shared-admin "$@"
grep -q "^Warning: Skipped .*gato-ci\.yml" "$work_dir/nested.log" ||
  fail "a second project in the repository shows no Skipped warning:"$'\n'"$(cat "$work_dir/nested.log")"

home_repo="$work_dir/home"
new_repository "$home_repo"
npm_cache=$(npm config get cache)
HOME="$home_repo" npm_config_cache="$npm_cache" create_in_repository "$home_repo/home-app" --skip-install "$@"
test -d "$home_repo/home-app/.git" || fail "a project in a home folder that is a repository has no repository of its own"
[ ! -e "$home_repo/.github" ] || fail "the wizard wrote workflows to the home folder"

# Checks a project's .env with checkEnv from @gatojs/env and the env schemas of the project's modules.
check_project_env() {
  cat >"$1/smoke-check-env.mts" <<'EOF'
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import { checkEnv, formatEnvReport } from "@gatojs/env";

const features = readdirSync("src/features").filter((name) => existsSync(`src/features/${name}/env.ts`));
const schemas = await Promise.all(
  features.map(async (name) => (await import(`./src/features/${name}/env.ts`)).envSchema),
);
const result = checkEnv({ ...parse(readFileSync(".env", "utf8")), NODE_ENV: "development" }, schemas);
if (!result.ok) {
  console.error(formatEnvReport(result.issues));
  process.exit(1);
}
EOF
  (cd "$1" && npx --no-install tsx smoke-check-env.mts) || fail "$1/.env does not pass checkEnv"
  rm "$1/smoke-check-env.mts"
}

[ "$(dependency_of "$app")" = "file:$gato_tarball" ] ||
  fail "the project does not use the packed gato-cli: $(dependency_of "$app")"
for kit_only in gato kit .wa packages/gato-cli packages/create-gato-app; do
  [ ! -e "$app/$kit_only" ] || fail "kit-only $kit_only reached the project"
done

registry_app="$work_dir/registry-app"
"$creator" "$registry_app" --source "$kit_dir" --yes --no-install --no-git
[ "$(dependency_of "$registry_app")" = "^$gato_version" ] ||
  fail "a project without --cli-source should depend on gato-cli ^$gato_version"
if [ "$(npm view "gato-cli@$gato_version" version 2>/dev/null || true)" = "$gato_version" ]; then
  assert_npm_ci "$registry_app"
else
  echo "skipped npm ci for registry-app: gato-cli $gato_version is not on npm yet"
fi
kit_only_lock_entries=$(node -e '
  const lock = require(process.argv[1]);
  const toolWorkspace = /^(\.\/)?packages\/(gato-cli|create-gato-app)(\/|$)/;
  const repositoryOnly = Object.entries(lock.packages)
    .filter(([key, entry]) =>
      toolWorkspace.test(key) ||
      toolWorkspace.test(entry.resolved ?? "") ||
      /(^|\/)create-gato-app$/.test(key) ||
      (entry.link === true && /(^|\/)gato-cli$/.test(key)))
    .map(([key]) => key);
  if (lock.name !== "registry-app") repositoryOnly.push(`name ${lock.name}`);
  console.log(repositoryOnly.join(" "));
' "$registry_app/package-lock.json")
[ -z "$kit_only_lock_entries" ] ||
  fail "the project lockfile keeps kit-only entries: $kit_only_lock_entries"

if [ "${SMOKE_INSTALL:-0}" = "1" ]; then
  [ -x "$app/node_modules/.bin/gato" ] || fail "the project has no node_modules/.bin/gato"
  [ "$(cd "$app" && npx --no-install gato --version)" = "$gato_version" ] ||
    fail "the project's gato is not $gato_version"
  # WHY: the project depends on gato-cli from the registry, which may not have this version yet;
  # --no-save installs the packed one under the same name without touching package.json.
  (cd "$registry_app" && npm install --no-save --no-audit --no-fund --ignore-scripts --silent "$gato_tarball")
  [ -x "$registry_app/node_modules/.bin/gato" ] ||
    fail "a project created without --cli-source has no node_modules/.bin/gato"
  [ "$(cd "$registry_app" && npx --no-install gato --version)" = "$gato_version" ] ||
    fail "the gato of a project created without --cli-source is not $gato_version"
  check_project_env "$app"
  # WHY: mail-app has the same modules as the installed app, so it borrows its node_modules
  # instead of a second npm install.
  ln -s "$app/node_modules" "$mail_app/node_modules"
  check_project_env "$mail_app"
fi

if [ "${SMOKE_INSTALL:-0}" = "1" ]; then
  busy_port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close();})')
  node -e 'require("net").createServer().listen(Number(process.argv[1]),"127.0.0.1")' "$busy_port" &
  holder=$!
  sleep 1
  busy_app="$work_dir/busy-app"
  busy_status=0
  DB_PORT="$busy_port" "$creator" "$busy_app" --source "$kit_dir" --yes --cli-source "$gato_tarball" \
    >"$work_dir/busy.log" 2>&1 || busy_status=$?
  kill "$holder"
  [ "$busy_status" = "1" ] || fail "a busy port should end with exit code 1, got $busy_status:"$'\n'"$(cat "$work_dir/busy.log")"
  grep -q "Port $busy_port (DB_PORT, service db) is already in use" "$work_dir/busy.log" ||
    fail "the busy port report does not name DB_PORT:"$'\n'"$(cat "$work_dir/busy.log")"
  grep -Eq "^ +DB_PORT=[0-9]+$" "$work_dir/busy.log" || fail "no DB_PORT suggestion in the report"
  if grep -q "^DB_PORT=" "$busy_app/.env"; then
    fail "a busy DB_PORT of the shell was saved in .env"
  fi
  grep -q "docker compose up -d --wait" "$work_dir/busy.log" || fail "next steps after a busy port miss docker compose up -d --wait"
  if docker ps --format '{{.Names}}' 2>/dev/null | grep -q "^busy-app-"; then
    fail "containers of busy-app were started despite the busy port"
  fi
  [ -z "$(git -C "$busy_app" status --porcelain)" ] || fail "busy-app is dirty after the first commit"
fi

echo "smoke test passed: gato-cli $gato_version, create-gato-app $creator_version"
