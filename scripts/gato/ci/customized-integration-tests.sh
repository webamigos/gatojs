#!/usr/bin/env bash
# The customized combo of the assemble-fixtures job: a selected subset of the integration tests, not the
# full suite (about 17 more minutes). Run it in the project directory after assemble-fixtures.sh customized.
# These are the tests that once failed in a customized project, and the project's own one.
set -euo pipefail

SELECTED_TESTS=(
  src/features/audit-logs/__tests__/auth-event-request-scope.integration.test.ts
  src/features/audit-logs/__tests__/organization-audit.integration.test.ts
  src/features/mcp/__tests__/authorization-server.integration.test.ts
  src/features/organizations/services/__tests__/custom-role-invitations.integration.test.ts
  src/features/partners/__tests__/partner-sign-up.integration.test.ts
  src/shared/lib/auth/__tests__/native-uuid-ids.integration.test.ts
  src/shared/lib/auth/__tests__/signup-gate-every-path.integration.test.ts
  src/test/integration/__tests__/stub-social-provider.integration.test.ts
)

missing=0
for file in "${SELECTED_TESTS[@]}"; do
  if [ ! -f "$file" ]; then
    echo "MISSING: $file" >&2
    missing=1
  fi
done
if [ "$missing" -ne 0 ]; then
  echo "FAIL: a selected integration test was moved or removed; update the list in $(basename "$0")" >&2
  exit 1
fi

npm run test:integration:all -- "${SELECTED_TESTS[@]}"
