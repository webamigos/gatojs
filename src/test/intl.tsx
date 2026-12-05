import { NextIntlClientProvider, type IntlError } from "next-intl";
import type { ComponentProps, ReactNode } from "react";

export function strictIntlOnError(error: IntlError): never {
  throw error;
}

export function TestIntlProvider({
  locale,
  messages,
  children,
}: {
  locale: string;
  messages: ComponentProps<typeof NextIntlClientProvider>["messages"];
  children: ReactNode;
}) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      onError={strictIntlOnError}
    >
      {children}
    </NextIntlClientProvider>
  );
}
