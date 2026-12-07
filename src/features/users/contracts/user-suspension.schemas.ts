import { z } from "zod";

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

const userId = z.string().min(1);

export const banUserSchema = z.object({
  userId,
  reason: z
    .string()
    .trim()
    .min(1, "users.reason-required")
    .max(REASON_MAX_LENGTH, "users.reason-too-long"),
  duration: z.enum(BAN_DURATIONS).default("indefinite"),
});

export const unbanUserSchema = z.object({ userId });

export const sendPasswordResetSchema = z.object({ userId });

export const revokeSessionsSchema = z.object({ userId });

export type BanUserValues = z.infer<typeof banUserSchema>;
