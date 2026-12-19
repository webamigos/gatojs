import en from "./messages/en.json";
import pl from "./messages/pl.json";

export type DevConsoleMessages = typeof en;

const MESSAGES_BY_LOCALE: Record<string, DevConsoleMessages> = { en, pl };

export function messagesForLocale(locale: string): DevConsoleMessages {
  return MESSAGES_BY_LOCALE[locale] ?? en;
}

export function consoleMessages(
  locale: string,
  appMessages: Record<string, unknown>,
): Record<string, unknown> {
  return { ...appMessages, ...messagesForLocale(locale) };
}
