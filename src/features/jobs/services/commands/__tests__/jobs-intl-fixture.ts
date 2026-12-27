import { createIntlMock } from "@/shared/lib/commands/__tests__/intl-fixture";

type Locale = "en" | "pl";

const JOBS_MESSAGES: Record<Locale, Record<string, string>> = {
  en: {
    "errors.unknown-job": "Unknown job",
    "errors.job-not-found": "The job no longer exists",
    "errors.job-not-failed": "The job is no longer failed",
    "errors.schedule-disabled": "The schedule is disabled",
    "errors.organization-switched":
      "You have switched to another organization. Refresh the page.",
    "errors.run-now-failed": "Could not run the schedule",
    "errors.run-now-denied": "You do not have permission to run schedules",
    "errors.retry-failed": "Could not retry the job",
    "errors.retry-denied": "You do not have permission to retry jobs",
  },
  pl: {
    "errors.unknown-job": "Nieznane zadanie",
    "errors.job-not-found": "Zadanie już nie istnieje",
    "errors.job-not-failed": "Zadanie nie jest już nieudane",
    "errors.schedule-disabled": "Harmonogram jest wyłączony",
    "errors.organization-switched":
      "Przełączono na inną organizację. Odśwież stronę.",
    "errors.run-now-failed": "Nie udało się uruchomić harmonogramu",
    "errors.run-now-denied": "Brak uprawnień do uruchamiania harmonogramów",
    "errors.retry-failed": "Nie udało się ponowić zadania",
    "errors.retry-denied": "Brak uprawnień do ponawiania zadań",
  },
};

interface IntlState {
  locale: Locale;
  failTranslations: boolean;
  translationCalls: number;
}

type TranslationsArgument = string | { namespace?: string; locale?: string };

export function createJobsIntlMock(state: IntlState) {
  const base = createIntlMock(state);
  return {
    getLocale: base.getLocale,
    getTranslations: async (argument?: TranslationsArgument) => {
      const namespace =
        typeof argument === "string" ? argument : argument?.namespace;
      if (namespace !== "jobs") {
        return base.getTranslations(argument);
      }
      state.translationCalls += 1;
      if (state.failTranslations) {
        throw new Error("translations unavailable");
      }
      const requested =
        typeof argument === "object" ? argument.locale : undefined;
      const locale: Locale =
        requested === "pl" || requested === "en" ? requested : state.locale;
      const table = JOBS_MESSAGES[locale];
      const translate = (key: string) => table[key] ?? `jobs.${key}`;
      return Object.assign(translate, {
        has: (key: string) => key in table,
        raw: translate,
        rich: translate,
        markup: translate,
      });
    },
  };
}
