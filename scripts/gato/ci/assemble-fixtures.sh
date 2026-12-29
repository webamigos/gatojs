#!/usr/bin/env bash
# The assemble-fixtures job: project-module fixtures are applied to a project created from the
# checked-out kit, then verified together in one run. Run it in the project directory.
# Usage: assemble-fixtures.sh <comma-separated fixtures: reports,notes,people,invoices,requests,
# or customized alone>
set -euo pipefail

: "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is not set}"

# A project leaves out the tests of GatoJS by default; this job checks them next to the fixtures.
export GATO_ALL_TESTS=true

FIXTURES_DIR="$GITHUB_WORKSPACE/packages/gato-cli/src/__tests__/fixtures"
REQUESTED="${1:-}"

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

wants() {
  [[ ",$REQUESTED," == *",$1,"* ]]
}

register_from_manifest_file() {
  NAME="$1" MANIFEST_FILE="$2" node -e '
    const fs = require("node:fs");
    const manifest = JSON.parse(fs.readFileSync(process.env.MANIFEST_FILE, "utf8"));
    const state = JSON.parse(fs.readFileSync(".gato/state.json", "utf8"));
    state.projectModules = { ...state.projectModules, [process.env.NAME]: { manifest } };
    fs.writeFileSync(".gato/state.json", JSON.stringify(state, null, 2) + "\n");
  '
}

apply_reports() {
  cp -R "$FIXTURES_DIR/reports-module/src" .
  register_from_manifest_file reports "$FIXTURES_DIR/reports-module/manifest.json"
}

apply_notes() {
  cp -R "$FIXTURES_DIR/project-module/." .
  node -e '
    const fs = require("node:fs");
    const state = JSON.parse(fs.readFileSync(".gato/state.json", "utf8"));
    state.projectModules = {
      ...state.projectModules,
      notes: {
        manifest: {
          name: "notes",
          version: "0.1.0",
          description: "Notatki",
          requires: [],
          files: ["src/features/notes/**", "prisma/schema/notes.prisma"],
          dependencies: {},
          devDependencies: {},
          env: [{ name: "NOTES_LIMIT", example: "10" }],
          schemaRelations: [{ model: "Organization", field: "notes Note[]" }],
          compose: null,
          ciSteps: null,
          workspaces: [],
        },
      },
    };
    fs.writeFileSync(".gato/state.json", JSON.stringify(state, null, 2) + "\n");
  '
}

apply_people() {
  cp -R "$FIXTURES_DIR/people-module/src" .
  register_from_manifest_file people "$FIXTURES_DIR/people-module/manifest.json"
}

apply_invoices() {
  cp -R "$FIXTURES_DIR/invoices-module/prisma" "$FIXTURES_DIR/invoices-module/src" .
  register_from_manifest_file invoices "$FIXTURES_DIR/invoices-module/manifest.json"
}

apply_requests() {
  cp -R "$FIXTURES_DIR/requests-module/prisma" "$FIXTURES_DIR/requests-module/src" \
    "$FIXTURES_DIR/requests-module/webhook-schemas.project.json" .
  register_from_manifest_file requests "$FIXTURES_DIR/requests-module/manifest.json"
}

# The settings an ordinary project changes: the tests of GatoJS must pass next to them.
apply_customized() {
  cp -R "$FIXTURES_DIR/customized-project/src" .
  register_from_manifest_file partners "$FIXTURES_DIR/customized-project/manifest.json"
  node -e '
    const fs = require("node:fs");
    const setVariable = (file, name, value) => {
      const text = fs.readFileSync(file, "utf8");
      const line = new RegExp("^" + name + "=.*$", "m");
      if (!line.test(text)) {
        console.error("FAIL: " + file + " has no " + name + "= line to replace");
        process.exit(1);
      }
      fs.writeFileSync(file, text.replace(line, name + "=" + value));
    };
    const setOrAddVariable = (file, name, value) => {
      const text = fs.readFileSync(file, "utf8");
      const line = new RegExp("^" + name + "=.*$", "m");
      if (line.test(text)) {
        fs.writeFileSync(file, text.replace(line, name + "=" + value));
        return;
      }
      const separator = text === "" || text.endsWith("\n") ? "" : "\n";
      fs.writeFileSync(file, text + separator + name + "=" + value + "\n");
    };
    setVariable(".env.example", "MULTI_ORG", "true");
    setVariable(".env.example", "MAIL_PROVIDER", "partners");
    if (fs.existsSync(".env")) {
      setVariable(".env", "MULTI_ORG", "true");
      setOrAddVariable(".env", "MAIL_PROVIDER", "partners");
      setOrAddVariable(".env", "AUTH_PUBLIC_SIGNUP", "true");
    }
  '
}

assert_gato_files_unchanged() {
  local doctor
  git add -A
  doctor=$(npm run --silent gato -- doctor --files)
  echo "$doctor"
  if ! printf '%s\n' "$doctor" | grep -qx "GatoJS files: no changes"; then
    fail "A fixture changed a Gato file; use an extension point instead."
  fi
}

[ -n "$REQUESTED" ] || fail "no fixtures requested"
IFS=',' read -r -a requested_names <<<"$REQUESTED"
for name in "${requested_names[@]}"; do
  case "$name" in
    reports | notes | people | invoices | requests | customized) ;;
    *) fail "unknown fixture: $name" ;;
  esac
done
if wants customized && [ "$REQUESTED" != customized ]; then
  fail "customized runs alone: it brings its own src/gato.config.ts"
fi

if wants reports; then apply_reports; fi
if wants notes; then apply_notes; fi
if wants people; then apply_people; fi
if wants invoices; then apply_invoices; fi
if wants requests; then apply_requests; fi
if wants customized; then apply_customized; fi

npm run gato -- generate

if wants invoices || wants requests; then
  npx prisma migrate dev --name add-fixtures
  npx prisma generate
fi

if wants invoices || wants requests || wants customized; then
  assert_gato_files_unchanged
fi

npm run typecheck
npm test

if wants invoices || wants requests; then
  npm run test:integration
fi

if wants notes || wants invoices || wants requests; then
  npm run build
fi

if wants invoices || wants requests; then
  npm run gato -- generate
  git diff --exit-code
fi
