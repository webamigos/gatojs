import { z } from "zod";
import { idSchema } from "@/shared/lib/ids";
import { contactText } from "./contact-text";

const GROUP_NAME_MAX = 80;

export const saveGroupSchema = z.object({
  id: idSchema.optional(),
  name: contactText(GROUP_NAME_MAX).min(1),
});

export const deleteGroupSchema = z.object({ id: idSchema });
