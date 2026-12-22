import "server-only";

import { env } from "@/env";
import { defaultLocale } from "@/i18n/config";
import { decidePermissionAccess } from "@/shared/lib/auth/permissions";
import { roleCatalog } from "@/shared/lib/auth/project-roles";
import { USER_ROLES } from "@/shared/lib/auth/roles";
import { logger } from "@/shared/lib/logger";
import { sendEmail } from "@/shared/lib/mail";
import type { EndpointDisabledProps } from "../contracts/disabled-email.schemas";
import { endpointDisabledEmail } from "../emails/endpoint-disabled";
import type { WebhookTransaction } from "./transaction";

const MANAGE = "webhooks.manage";
const NOT_SENT = "webhook endpoint notice was not sent";

export function endpointPageUrl(endpointId: string): string {
  return `${env.APP_URL.replace(/\/$/, "")}/webhooks/${endpointId}`;
}

function managerRoles(): string[] {
  return roleCatalog.roles
    .filter(
      ({ name, base }) =>
        decidePermissionAccess(
          {
            userRole: USER_ROLES.USER,
            orgRole: base,
            memberRole: name,
            multiOrg: env.MULTI_ORG,
          },
          MANAGE,
        ).allowed,
    )
    .map(({ name }) => name);
}

async function managerEmails(
  tx: WebhookTransaction,
  organizationId: string,
): Promise<string[]> {
  const members = await tx.member.findMany({
    where: { organizationId, role: { in: managerRoles() } },
    select: { user: true },
  });
  return members.map(({ user }) => user.email);
}

async function mailTo(
  tx: WebhookTransaction,
  to: string,
  organizationId: string,
  props: EndpointDisabledProps,
): Promise<boolean> {
  try {
    const result = await sendEmail({
      template: endpointDisabledEmail,
      to,
      props,
      locale: defaultLocale,
      organizationId,
      tx,
    });
    if (!result.ok) {
      logger.error(NOT_SENT, { organizationId, code: result.code });
    }
    return result.ok;
  } catch (error) {
    logger.error(NOT_SENT, { organizationId, err: error });
    return false;
  }
}

export async function mailEndpointDisabled(
  tx: WebhookTransaction,
  organizationId: string,
  props: EndpointDisabledProps,
): Promise<{ accepted: number }> {
  let accepted = 0;
  for (const email of await managerEmails(tx, organizationId)) {
    accepted += (await mailTo(tx, email, organizationId, props)) ? 1 : 0;
  }
  return { accepted };
}
