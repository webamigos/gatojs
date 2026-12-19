import { NextIntlClientProvider, type IntlError } from "next-intl";
import type { ComponentProps, ReactNode } from "react";

export function strictIntlOnError(error: IntlError): never {
  throw error;
}

export function TestIntlProvider({
  locale,
  messages,
  timeZone,
  children,
}: {
  locale: string;
  messages: ComponentProps<typeof NextIntlClientProvider>["messages"];
  timeZone?: string;
  children: ReactNode;
}) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone={timeZone}
      onError={strictIntlOnError}
    >
      {children}
    </NextIntlClientProvider>
  );
}
