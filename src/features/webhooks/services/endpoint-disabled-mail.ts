import "server-only";

import { env } from "@/env";
import { defaultLocale } from "@/i18n/config";
import { logger } from "@/shared/lib/logger";
import { sendEmail } from "@/shared/lib/mail";
import { prisma } from "@/shared/lib/prisma";
import type { EndpointDisabledProps } from "../contracts/disabled-email.schemas";
import { endpointDisabledEmail } from "../emails/endpoint-disabled";

const NOT_SENT = "webhook endpoint notice was not sent";

export function endpointPageUrl(endpointId: string): string {
  return `${env.APP_URL.replace(/\/$/, "")}/webhooks/${endpointId}`;
}

async function managerEmails(organizationId: string): Promise<string[]> {
  const members = await prisma.member.findMany({
    where: { organizationId, role: { in: ["owner", "admin"] } },
    select: { user: { select: { email: true } } },
  });
  return members.map(({ user }) => user.email);
}

async function mailTo(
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
    });
    if (!result.ok) {
      logger.error(NOT_SENT, { organizationId, code: result.code });
    }
  } catch (error) {
    logger.error(NOT_SENT, { organizationId, err: error });
  }
}

export async function mailEndpointDisabled(
  organizationId: string,
  props: EndpointDisabledProps,
): Promise<void> {
  for (const email of await managerEmails(organizationId)) {
    await mailTo(email, organizationId, props);
  }
}
