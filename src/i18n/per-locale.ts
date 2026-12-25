import type { MessageLocale } from "./messages.generated";

export type PerLocale<T> = Partial<Record<MessageLocale, T>>;
