import * as z from "zod/mini";

import { COOKIE_CATEGORIES, type CookieCategory } from "./legal-config.schemas";

const consentChoicesShape = Object.fromEntries(
  COOKIE_CATEGORIES.map((category) => [category, z.optional(z.boolean())]),
) as Record<CookieCategory, z.ZodMiniOptional<z.ZodMiniBoolean>>;

export const consentCookieSchema = z.object({
  v: z.int().check(z.minimum(1)),
  c: z.object(consentChoicesShape),
  t: z.int().check(z.minimum(0)),
});

export type ConsentCookiePayload = z.infer<typeof consentCookieSchema>;
