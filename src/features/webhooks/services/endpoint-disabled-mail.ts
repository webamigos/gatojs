import "server-only";

import { env } from "@/env";
import { defaultLocale } from "@/i18n/config";
import { logger } from "@/shared/lib/logger";
import { sendEmail } from "@/shared/lib/mail";
import type { EndpointDisabledProps } from "../contracts/disabled-email.schemas";
import { endpointDisabledEmail } from "../emails/endpoint-disabled";
import type { WebhookTransaction } from "./transaction";

const NOT_SENT = "webhook endpoint notice was not sent";

export function endpointPageUrl(endpointId: string): string {
  return `${env.APP_URL.replace(/\/$/, "")}/webhooks/${endpointId}`;
}

async function managerEmails(
  tx: WebhookTransaction,
  organizationId: string,
): Promise<string[]> {
  const members = await tx.member.findMany({
    where: { organizationId, role: { in: ["owner", "admin"] } },
    select: { user: { select: { email: true } } },
  });
  return members.map(({ user }) => user.email);
}

async function mailTo(
  tx: WebhookTransaction,
  to: string,
  organizationId: string,
  props: EndpointDisabledProps,
): Promise<void> {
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
  } catch (error) {
    logger.error(NOT_SENT, { organizationId, err: error });
  }
}

export async function mailEndpointDisabled(
  tx: WebhookTransaction,
  organizationId: string,
  props: EndpointDisabledProps,
): Promise<void> {
  for (const email of await managerEmails(tx, organizationId)) {
    await mailTo(tx, email, organizationId, props);
  }
}
