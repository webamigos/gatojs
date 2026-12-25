import type { ReactElement } from "react";
import type { z } from "zod";
import { defaultLocale, locales, type Locale } from "@/i18n/config";
import type { PerLocale } from "@/i18n/per-locale";
import type { GeneratedLocale } from "@/i18n/project-locales";
import { MailOptionsError } from "./errors";

const EMAIL_ID = /^[a-z0-9-]+\.[a-z0-9-]+$/;

export type EmailMessages<M> = PerLocale<M> & { en: M };

export type EmailTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export type EmailContext<S extends z.ZodType, M = undefined> = {
  locale: Locale;
  props: z.output<S>;
  messages: M;
  t: EmailTranslator;
  organizationName: string | null;
};

export type EmailDefinition<S extends z.ZodType = z.ZodType, M = undefined> = {
  id: string;
  props: S;
  messages?: EmailMessages<M>;
  subject(context: EmailContext<S, M>): string;
  render(context: EmailContext<S, M>): ReactElement;
  text?(context: EmailContext<S, M>): string;
  sensitive?: boolean;
};

export type LocalizedMessages<M> = Record<GeneratedLocale, M> & PerLocale<M>;

export function defineEmail<S extends z.ZodType, M = undefined>(
  definition: EmailDefinition<S, M>,
): EmailDefinition<S, M> {
  if (!EMAIL_ID.test(definition.id)) {
    throw new MailOptionsError(
      `Email id "${definition.id}" must look like module.name`,
    );
  }
  return definition;
}

export function pickMessages<M>(messages: EmailMessages<M>, locale: Locale): M {
  return messages[locale] ?? messages.en;
}

export function resolveMailLocale(value: string | undefined): Locale {
  return locales.find((locale) => locale === value) ?? defaultLocale;
}
