import { cookies } from "next/headers";
import { redirect } from "@/i18n/routing";
import { env } from "@/env";
import { getCurrentUserWithImpersonation } from "@/shared/lib/auth/helpers";
import {
  getOrgContext,
  NoOrganizationError,
  type OrgContext,
} from "@/shared/lib/auth/org-context";
import {
  AppSidebar,
  MobileHeader,
  SidebarProvider,
} from "@/shared/components/app-sidebar";
import { ColumnVisibilityProvider } from "@/components/ui/column-visibility-provider";
import { readColumnVisibilityCookies } from "@/shared/lib/list/column-visibility";
import { parseSidebarState, SIDEBAR_COOKIE } from "@/shared/lib/sidebar-state";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { ServiceModeBanner } from "@/shared/components/service-mode/service-mode-banner";
import { TimezoneProvider } from "@/shared/components/timezone/timezone-provider";
import { Slot } from "@/shared/components/slot";
import { ImpersonationBanner } from "@/features/users/components/impersonation-banner";
import { OrgSwitcher } from "@/features/organizations/components/org-switcher";
import { getSwitchableOrganizationsQuery } from "@/features/organizations/services/queries/switchable-organizations-query";

interface AppLayoutProps {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}

async function resolveOrgContext(locale: string): Promise<OrgContext> {
  try {
    return await getOrgContext();
  } catch (error) {
    if (error instanceof NoOrganizationError) {
      return redirect({ href: "/no-organization", locale });
    }
    throw error;
  }
}

export default async function AppLayout({ children, params }: AppLayoutProps) {
  const { locale } = await params;
  const contextRead = resolveOrgContext(locale);
  const userAndSwitcherRead = Promise.all([
    getCurrentUserWithImpersonation(),
    getSwitchableOrganizationsQuery(),
  ]);
  // WHY: all reads settle before one is awaited, so the redirect of the context wins over the
  // result of the others and no rejection is left unhandled.
  await Promise.allSettled([contextRead, userAndSwitcherRead]);
  const orgContext = await contextRead;
  const [
    { user, impersonatedBy, expiresAt, impersonationReason },
    switchableOrganizations,
  ] = await userAndSwitcherRead;
  if (!user) {
    return redirect({ href: "/sign-in", locale });
  }
  const requestCookies = (await cookies()).getAll();
  const savedColumns = readColumnVisibilityCookies(requestCookies);
  const savedSidebar = parseSidebarState(
    requestCookies.find(({ name }) => name === SIDEBAR_COOKIE)?.value,
  );
  const multiOrg = env.MULTI_ORG;
  const accessContext = {
    userRole: orgContext.userRole,
    orgRole: orgContext.orgRole,
    memberRole: orgContext.memberRole,
    multiOrg,
  };
  const activeOrganizationName =
    switchableOrganizations.find(
      (organization) => organization.id === orgContext.organizationId,
    )?.name ?? "";

  return (
    <TimezoneProvider timezone={orgContext.timezone}>
      <ServiceModeProvider
        active={orgContext.serviceMode}
        organizationId={orgContext.organizationId}
        organizationName={activeOrganizationName}
      >
        <SidebarProvider saved={savedSidebar}>
          <ServiceModeBanner />
          <ImpersonationBanner
            active={impersonatedBy !== null}
            userName={user.name || user.email}
            reason={impersonationReason}
            expiresAt={expiresAt?.toISOString() ?? ""}
          />
          <div className="flex min-h-screen">
            <AppSidebar
              accessContext={accessContext}
              userName={user.name}
              userEmail={user.email}
              organizationSwitcher={
                <OrgSwitcher
                  organizations={switchableOrganizations}
                  activeOrganizationId={orgContext.organizationId}
                  canCreateOrganization={multiOrg}
                />
              }
              footer={
                <Slot
                  id="app.sidebar.footer"
                  context={{ organizationId: orgContext.organizationId }}
                  viewer={accessContext}
                />
              }
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <MobileHeader />
              <main className="flex-1 space-y-4 p-4 md:p-6">
                <div
                  data-slot="app-header-actions"
                  className="flex flex-wrap items-center justify-end gap-2 empty:hidden"
                >
                  <Slot
                    id="app.header.actions"
                    context={{ organizationId: orgContext.organizationId }}
                    viewer={accessContext}
                  />
                </div>
                <ColumnVisibilityProvider saved={savedColumns}>
                  {children}
                </ColumnVisibilityProvider>
              </main>
            </div>
          </div>
        </SidebarProvider>
      </ServiceModeProvider>
    </TimezoneProvider>
  );
}
