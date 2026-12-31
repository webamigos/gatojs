import { z } from "zod";
import { calendarDaySchema } from "@/shared/lib/timezone/calendar-day-schemas";

export const readyPeriodSchema = z.object({
  period: z.enum(["7d", "30d", "90d", "month", "year"]),
});

export const ownRangeSchema = z.object({
  period: z.literal("custom"),
  from: calendarDaySchema,
  to: calendarDaySchema,
});
