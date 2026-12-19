import { getRequestConfig } from "next-intl/server";
import gatoConfig from "@/gato.config";
import { resolveTimezone } from "@/shared/lib/timezone";
import { loadMessages } from "./load-messages";
import { routing } from "./routing";

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;

  const locale =
    requested &&
    routing.locales.includes(requested as (typeof routing.locales)[number])
      ? (requested as (typeof routing.locales)[number])
      : routing.defaultLocale;

  return {
    locale,
    messages: await loadMessages(locale),
    timeZone: resolveTimezone(null, gatoConfig.timezone),
  };
});
