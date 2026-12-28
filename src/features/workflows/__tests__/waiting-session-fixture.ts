import type { OrgContext } from "@/shared/lib/auth/org-context";
import { serverIntl } from "./request-intl-fixture";
import { probe } from "./requests-module-fixture";

export const waitingIntl = {
  ...serverIntl,
  setRequestLocale: () => undefined,
};

export function signInTo(
  { userId, organizationId }: Pick<OrgContext, "userId" | "organizationId">,
  role = "user",
): void {
  probe.session = {
    user: { id: userId, role },
    session: {
      id: "session-1",
      activeOrganizationId: organizationId,
      impersonatedBy: null,
    },
  };
}
