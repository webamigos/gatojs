import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getOrgContext } from "@/shared/lib/auth/org-context";
import { countInAction, countInScopedAction } from "./actions";
import { countMembers } from "./count-members";
import { ProbeAction } from "./probe-action";
import { ProbeChild } from "./probe-child";

interface TenantProbePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TenantProbePage({
  searchParams,
}: TenantProbePageProps) {
  const { organization, actionOrganization = organization } =
    await searchParams;
  if (
    typeof organization !== "string" ||
    typeof actionOrganization !== "string"
  ) {
    notFound();
  }
  await getOrgContext();
  const renderId = randomUUID();
  const members = await countMembers(organization);
  return (
    <div>
      <span data-testid="probe-page" data-render={renderId}>
        {members}
      </span>
      <Suspense fallback={<span>Counting</span>}>
        <ProbeChild organizationId={organization} renderId={renderId} />
      </Suspense>
      <ProbeAction
        label="Count in an action"
        testId="probe-action"
        organizationId={actionOrganization}
        action={countInAction}
      />
      <ProbeAction
        label="Count in a scoped action"
        testId="probe-scoped-action"
        organizationId={actionOrganization}
        action={countInScopedAction}
      />
    </div>
  );
}
