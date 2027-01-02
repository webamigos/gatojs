import type { ReactNode } from "react";
import { createTranslator } from "next-intl";
import { vi } from "vitest";
import coreEnglish from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { strictIntlOnError, TestIntlProvider } from "@/test/intl";
import english from "../../i18n/en.json";
import polish from "../../i18n/pl.json";

const MESSAGES = {
  en: { ...coreEnglish, "share-links": english },
  pl: { ...corePolish, "share-links": polish },
};

export type Locale = keyof typeof MESSAGES;

export const LINK_ID = "0190a000-0000-7000-8000-00000000b001";
export const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000a001";

export const page = { locale: "en" as Locale };

export const refresh = vi.fn();
export const toastSuccess = vi.fn();
export const toastError = vi.fn();

const router = { refresh, push: vi.fn(), replace: vi.fn() };

export const routing = { useRouter: () => router };
export const sonner = { toast: { success: toastSuccess, error: toastError } };

export const intlServer = {
  setRequestLocale: () => undefined,
  getLocale: async () => page.locale,
  getTranslations: async (scope?: string | { namespace?: string }) =>
    createTranslator({
      locale: page.locale,
      messages: MESSAGES[page.locale],
      namespace: (typeof scope === "string"
        ? scope
        : scope?.namespace) as never,
      onError: strictIntlOnError,
    }),
};

export function inLinksApp(
  children: ReactNode,
  {
    locale = page.locale,
    serviceMode = false,
  }: { locale?: Locale; serviceMode?: boolean } = {},
) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={MESSAGES[locale]}
      timeZone="UTC"
    >
      <ServiceModeProvider
        active={serviceMode}
        organizationId={ORGANIZATION_ID}
        organizationName="Alfa"
      >
        {children}
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}
