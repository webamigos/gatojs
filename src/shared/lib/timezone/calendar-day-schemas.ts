import { z } from "zod";
import { isCalendarDay } from "./timezone";

export const calendarDaySchema = z.iso.date().refine(isCalendarDay);

export const optionalCalendarDaySchema = z
  .string()
  .transform((day) => (day === "" ? null : day))
  .pipe(calendarDaySchema.nullable());
