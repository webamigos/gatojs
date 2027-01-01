import type { ComponentProps, ReactNode } from "react";
import { vi } from "vitest";
import coreEnglish from "@/app/messages/en.json";
import corePolish from "@/app/messages/pl.json";
import { ServiceModeProvider } from "@/shared/components/service-mode/service-mode-provider";
import { TestIntlProvider } from "@/test/intl";
import english from "../../i18n/en.json";
import polish from "../../i18n/pl.json";

const MESSAGES = {
  en: { ...coreEnglish, "feature-flags": english },
  pl: { ...corePolish, "feature-flags": polish },
};

export const ORGANIZATION_ID = "0190a000-0000-7000-8000-00000000a001";

export const refresh = vi.fn();
export const push = vi.fn();
export const toastSuccess = vi.fn();
export const currentSearch = { value: "" };

const router = { refresh, push, replace: vi.fn() };

export const routing = {
  useRouter: () => router,
  usePathname: () => "/admin/flags",
  Link: ({ href, children, ...props }: ComponentProps<"a">) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
};

export const navigation = {
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(currentSearch.value),
};

export const sonner = { toast: { success: toastSuccess, error: vi.fn() } };

export function inFlagsApp(
  children: ReactNode,
  {
    locale = "en",
    serviceMode = false,
    organizationId = ORGANIZATION_ID,
  }: {
    locale?: keyof typeof MESSAGES;
    serviceMode?: boolean;
    organizationId?: string;
  } = {},
) {
  return (
    <TestIntlProvider
      locale={locale}
      messages={MESSAGES[locale]}
      timeZone="UTC"
    >
      <ServiceModeProvider
        active={serviceMode}
        organizationId={organizationId}
        organizationName="Acme"
      >
        {children}
      </ServiceModeProvider>
    </TestIntlProvider>
  );
}

export const CHANGE_FAILED = {
  success: false,
  code: "feature-flags.change-failed",
  error: "The flag was not changed",
};
