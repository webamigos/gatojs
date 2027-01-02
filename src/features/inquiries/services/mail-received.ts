import { env } from "@/env";
import { defaultLocale } from "@/i18n/config";
import { activeUserWhere } from "@/shared/lib/auth/account-status-where";
import type { EventOf } from "@/shared/lib/events";
import { logger } from "@/shared/lib/logger";
import { sendEmail, type SendEmailResult } from "@/shared/lib/mail";
import { prisma } from "@/shared/lib/prisma";
import { formLocaleSchema } from "../contracts/form.schemas";
import { confirmationEmail } from "../emails/confirmation";
import { newInquiryEmail } from "../emails/new-inquiry";
import { claimConfirmation } from "./claim-confirmation";

type Received = EventOf<"inquiries.received">;

function logUnsent(
  { organizationId, payload: { inquiryId } }: Received,
  result: SendEmailResult,
): void {
  if (!result.ok) {
    logger.error("[INQUIRIES] A mail about an inquiry was not sent", {
      organizationId,
      inquiryId,
      code: result.code,
    });
  }
}

export async function mailConfirmation(event: Received): Promise<void> {
  const { id, organizationId, payload } = event;
  const { inquiryId } = payload;
  const inquiry = await prisma.inquiry.findFirst({
    where: {
      id: inquiryId,
      organizationId,
      form: { organizationId, isConfirmationOn: true },
    },
    select: {
      email: true,
      form: { select: { locale: true } },
      organization: { select: { name: true } },
    },
  });
  if (inquiry === null) {
    return;
  }
  const { email, form, organization } = inquiry;
  if (!(await claimConfirmation({ organizationId, inquiryId, email }))) {
    return;
  }
  const result = await sendEmail({
    template: confirmationEmail,
    to: email,
    props: { organization: organization.name },
    locale: formLocaleSchema.catch(defaultLocale).parse(form.locale),
    organizationId,
    idempotencyKey: `inquiries.confirmation:${id}`,
  });
  logUnsent(event, result);
}

export async function mailNewInquiry(event: Received): Promise<void> {
  const { id, organizationId, payload } = event;
  const { inquiryId, formId } = payload;
  const form = await prisma.inquiryForm.findFirst({
    where: { id: formId, organizationId },
    select: { notifiedUserIds: true },
  });
  const members = await prisma.member.findMany({
    where: {
      organizationId,
      userId: { in: form?.notifiedUserIds ?? [] },
      user: activeUserWhere(new Date()),
    },
    select: { user: { select: { id: true, email: true } } },
  });
  const url = `${env.APP_URL.replace(/\/$/, "")}/inquiries/${inquiryId}`;
  const results = await Promise.all(
    members.map(({ user }) =>
      sendEmail({
        template: newInquiryEmail,
        to: user.email,
        props: { url },
        locale: defaultLocale,
        organizationId,
        idempotencyKey: `inquiries.new-inquiry:${id}:${user.id}`,
      }),
    ),
  );
  for (const result of results) {
    logUnsent(event, result);
  }
}
