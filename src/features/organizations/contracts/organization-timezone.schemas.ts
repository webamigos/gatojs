import { z } from "zod";
import { isIanaTimeZone } from "@/shared/lib/timezone";

export const updateOrganizationTimezoneSchema = z.object({
  timezone: z.string().refine(isIanaTimeZone).nullable(),
});

export type UpdateOrganizationTimezoneInput = z.infer<
  typeof updateOrganizationTimezoneSchema
>;
