import { z } from "zod";
import { idSchema, isId } from "@/shared/lib/ids";
import { ACCOUNT_ACTION_CODES } from "./user-suspension.messages";

export const REASON_MAX_LENGTH = 500;

export const BAN_DURATIONS = ["1d", "7d", "30d", "indefinite"] as const;

export type BanDuration = (typeof BAN_DURATIONS)[number];

const SECONDS_PER_DAY = 86_400;

const DURATION_SECONDS: Record<BanDuration, number | null> = {
  "1d": SECONDS_PER_DAY,
  "7d": 7 * SECONDS_PER_DAY,
  "30d": 30 * SECONDS_PER_DAY,
  indefinite: null,
};

export function banDurationSeconds(duration: BanDuration): number | null {
  return DURATION_SECONDS[duration];
}

export const userIdSchema = z
  .string()
  .min(1)
  .refine(isId, ACCOUNT_ACTION_CODES.notFound)
  .pipe(idSchema);

export const reasonSchema = z
  .string()
  .trim()
  .min(1, "users.reason-required")
  .max(REASON_MAX_LENGTH, "users.reason-too-long");

export const banUserSchema = z.object({
  userId: userIdSchema,
  reason: reasonSchema,
  duration: z.enum(BAN_DURATIONS).default("indefinite"),
});

export const unbanUserSchema = z.object({ userId: userIdSchema });

export const sendPasswordResetSchema = z.object({ userId: userIdSchema });

export const revokeSessionsSchema = z.object({ userId: userIdSchema });

export const resetTwoFactorSchema = z.object({ userId: userIdSchema });

export type BanUserValues = z.infer<typeof banUserSchema>;
