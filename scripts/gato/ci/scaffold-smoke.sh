#!/usr/bin/env bash
# The "Scaffold every kind" step of the Assemble job: runs every `gato new` kind in a project
# created from the checked-out GatoJS, so the job's later migrate, generate diff, verify and
# integration steps run on the scaffold. Run it in the project directory.
set -euo pipefail

: "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is not set}"

FIXTURE="$GITHUB_WORKSPACE/scripts/gato/ci/scaffold-fixture/notes-isolation.integration.test.ts"
FIXTURE_TARGET="src/features/notes/services/__tests__"
ARCHIVE_FIXTURE="$GITHUB_WORKSPACE/scripts/gato/ci/scaffold-fixture/shop-archive.integration.test.ts"
ARCHIVE_FIXTURE_TARGET="src/features/shop/services/__tests__"

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

tree_state() {
  git status --porcelain --untracked-files=all
}

expect_refusal() {
  local before after
  before=$(tree_state)
  if npm run gato -- "$@"; then
    fail "gato $* was accepted; it must refuse"
  fi
  after=$(tree_state)
  [ "$before" == "$after" ] || fail "gato $* refused but changed the working tree"
}

npm run gato -- new feature notes
npm run gato -- new model notes Note
npm run gato -- new query notes list-notes
npm run gato -- new query notes get-note --kind get
npm run gato -- new command notes create-note
npm run gato -- new command notes delete-note --kind delete
npm run gato -- new command notes archive-notes --kind custom
npm run gato -- new page notes 'notes/[id]' --query get-note
npm run gato -- new command notes rename-note --kind update
npm run gato -- new mcp-tool notes list
npm run gato -- new mcp-tool notes get --kind get
npm run gato -- new mcp-tool notes find --query get-note
npm run gato -- new feature shop
npm run gato -- new model shop Order --archivable --archive-reason
npm run gato -- new command shop delete-order --kind delete
npm run gato -- new command shop archive-order --kind archive --reason required
npm run gato -- new command shop restore-order --kind restore

# The project ran `prisma generate` on install, before Note existed.
npx prisma generate

expect_refusal new feature notes
expect_refusal new query notes list-notes --dry-run

before_dry_run=$(tree_state)
report=$(npm run --silent gato -- new command notes tag-note --kind custom --dry-run --json)
echo "$report"
REPORT="$report" node -e '
  const report = JSON.parse(process.env.REPORT);
  if (report.ok !== true) {
    console.error("the dry-run report is not ok");
    process.exit(1);
  }
' || fail "gato new command notes tag-note --dry-run --json did not report ok: true"
[ "$before_dry_run" == "$(tree_state)" ] || fail "the dry run changed the working tree"

npx prettier --check src/features/notes "src/app/[locale]/(app)/notes"
npx prettier --check src/features/shop "src/app/[locale]/(app)/shop"

mkdir -p "$FIXTURE_TARGET" "$ARCHIVE_FIXTURE_TARGET"
cp "$FIXTURE" "$FIXTURE_TARGET/"
cp "$ARCHIVE_FIXTURE" "$ARCHIVE_FIXTURE_TARGET/"

# The job's later `git diff --exit-code` compares the working tree with the index.
git add -A
