import { devtoolsProbe } from "@/shared/lib/devtools/probe";
import { currentRequestMemo } from "@/shared/lib/request-memo";
import {
  currentOrganizationScope,
  TenantScopeError,
} from "@/shared/lib/tenant-scope";
import { currentRequestOrganization } from "@/shared/lib/tenant-scope/request-organization";
import type { Flag } from "./define-flag";
import { explainValue, type ExplainedValue } from "./effective-value";
import { areKnown } from "./services/flag-values";
import { savedFlagValues } from "./services/saved-flag-values";
import { testValues } from "./services/test-values";

export { defineFlag, type Flag } from "./define-flag";

type Answer = Omit<ExplainedValue, "source"> & {
  source: ExplainedValue["source"] | "not-read";
};

function assertInScope(organizationId: string): void {
  const refuseOutside = (
    scope: string | undefined,
    violation: "outside-job-organization" | "outside-request-organization",
  ) => {
    if (scope !== undefined && scope !== organizationId) {
      throw new TenantScopeError(
        "FeatureFlagOrganizationValue",
        "findMany",
        violation,
      );
    }
  };
  refuseOutside(currentOrganizationScope(), "outside-job-organization");
  refuseOutside(currentRequestOrganization(), "outside-request-organization");
}

async function savedAnswer(
  flag: Flag,
  organizationId: string | null,
): Promise<Answer> {
  const saved = savedFlagValues();
  const [app, organization] = await Promise.all([
    saved.app(),
    organizationId === null ? undefined : saved.organization(organizationId),
  ]);
  const state = app.get(flag.key);
  const isSomeUnknown = !areKnown(app) || !areKnown(organization);
  // WHY: with half of the values a flag could be on for an organization that has it off, so only
  // the stop for everybody counts then.
  if (isSomeUnknown && state !== "off-for-everybody") {
    return { isOn: flag.default, source: "not-read" };
  }
  return explainValue(flag, {
    app: state,
    organization: organization?.get(flag.key),
  });
}

export async function isFlagEnabled(
  flag: Flag,
  organizationId: string | null,
): Promise<boolean> {
  if (organizationId !== null) {
    assertInScope(organizationId);
  }
  const values = testValues();
  if (values !== undefined) {
    return values[flag.key] ?? flag.default;
  }
  const memo = currentRequestMemo();
  const question = `feature-flags:${flag.key}:${String(organizationId)}`;
  const remembered = memo?.get(question) as Promise<Answer> | undefined;
  const answer = remembered ?? savedAnswer(flag, organizationId);
  memo?.set(question, answer);
  const { isOn, source } = await answer;
  devtoolsProbe.record("feature-flags.question", () => ({
    key: flag.key,
    organizationId,
    isOn,
    source,
  }));
  return isOn;
}
