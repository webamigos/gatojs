import { z } from "zod";

export const FLAG_NOTE_MAX_LENGTH = 500;

const key = z.string();

const note = z.string().trim().max(FLAG_NOTE_MAX_LENGTH).optional();

export const setAppValueSchema = z.strictObject({
  key,
  state: z.enum(["default", "on", "off-for-everybody"]),
  note,
});

export const setOrganizationValueSchema = z.strictObject({
  key,
  targetOrganizationId: z.uuid().toLowerCase(),
  value: z.enum(["default", "on", "off"]),
  note,
});

export const removeFlagValuesSchema = z.strictObject({ key });
