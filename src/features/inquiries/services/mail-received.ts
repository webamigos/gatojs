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

export async function mailConfirmation(event: Received): Promise<void> {
  throw new Error("not implemented");
}

export async function mailNewInquiry(event: Received): Promise<void> {
  throw new Error("not implemented");
}
