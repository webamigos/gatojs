import { setRequestLocale } from "next-intl/server";
import { env } from "@/env";
import { passwordEnabled } from "@/shared/lib/app/password-enabled";
import { twoFactorEnabled } from "@/shared/lib/app/two-factor-enabled";
import { Slot } from "@/shared/components/slot";
import { requireModuleAccess } from "@/shared/lib/auth/require-module-access";
import { isGlobalAdmin } from "@/shared/lib/auth/roles";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { assignableRoles } from "@/shared/lib/auth/role-assignment";
import { UsersManager } from "@/features/users/components/users-manager";
import { readUserListFilters } from "@/features/users/contracts/user-list.schemas";
import { listUserAccountsQuery } from "@/features/users/services/queries/user-account-queries";
import { OrganizationMembers } from "@/features/organizations/components/organization-members";
import { readMemberListFilters } from "@/features/organizations/contracts/member-list.schemas";
import { listOrganizationMembersQuery } from "@/features/organizations/services/queries/organization-queries";

interface UsersPageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function UsersPage({
  params,
  searchParams,
}: UsersPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const {
    userId,
    userRole,
    organizationId,
    orgRole,
    memberRole,
    impersonatedBy,
  } = await requireModuleAccess("users");

  const query = await searchParams;

  if (isGlobalAdmin(userRole)) {
    const result = await listUserAccountsQuery(query);
    return (
      <UsersManager
        result={result}
        filters={readUserListFilters(query)}
        currentUserId={userId}
        currentUserRole={userRole}
        adminImpersonation={env.ADMIN_IMPERSONATION}
        organizationId={organizationId}
        currentOrgRole={orgRole}
        multiOrg={env.MULTI_ORG}
        impersonating={impersonatedBy !== null}
        passwordEnabled={passwordEnabled()}
        twoFactorEnabled={twoFactorEnabled()}
        roles={assignableRoles({
          catalog: roleCatalog,
          actor: { userRole, memberRole: memberRole ?? null },
          targetCurrentRole: null,
        })}
      />
    );
  }

  const data = await listOrganizationMembersQuery(query);
  return (
    <OrganizationMembers
      organizationName={data.organizationName}
      currentUserId={data.currentUserId}
      currentRole={data.currentRole}
      result={data.members}
      filters={readMemberListFilters(query)}
      invitations={data.invitations}
      inviteRoles={data.inviteRoles}
      actions={
        <Slot
          id="app.list.actions"
          context={{ list: "organizations.members" }}
          viewer={{ userRole, orgRole, multiOrg: env.MULTI_ORG }}
        />
      }
    />
  );
}
