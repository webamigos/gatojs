import type { prisma } from "@/shared/lib/prisma";

export type WebhookTransaction = Pick<
  typeof prisma,
  | "webhookEndpoint"
  | "webhookEvent"
  | "webhookDelivery"
  | "webhookAttempt"
  | "member"
  | "$executeRaw"
>;
