import { readFileSync } from "node:fs";
import path from "node:path";
import { createIntlMock } from "@/shared/lib/commands/__tests__/intl-fixture";

type TranslationsArgument = string | { namespace?: string; locale?: string };

function shippedMessage(key: string): string | undefined {
  const messages: unknown = JSON.parse(
    readFileSync(
      path.join(process.cwd(), "src/features/webhooks/i18n/en.json"),
      "utf8",
    ),
  );
  const found = key
    .split(".")
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );
  return typeof found === "string" ? found : undefined;
}

// WHY: the text comes from the shipped en.json, so a command test also proves that its code has a message.
export function createWebhooksIntlMock() {
  const base = createIntlMock({
    locale: "en",
    failTranslations: false,
    translationCalls: 0,
  });
  return {
    getLocale: base.getLocale,
    getTranslations: async (argument?: TranslationsArgument) => {
      const namespace =
        typeof argument === "string" ? argument : argument?.namespace;
      if (namespace !== "webhooks") {
        return base.getTranslations(argument);
      }
      const translate = (key: string) =>
        shippedMessage(key) ?? `webhooks.${key}`;
      return Object.assign(translate, {
        has: (key: string) => shippedMessage(key) !== undefined,
        raw: translate,
        rich: translate,
        markup: translate,
      });
    },
  };
}
