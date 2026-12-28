import { within } from "@testing-library/dom";
// @ts-expect-error jsdom ships no types and the project does not install them
import { JSDOM } from "jsdom";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { prerender } from "react-dom/static";
import coreEn from "@/app/messages/en.json";
import corePl from "@/app/messages/pl.json";
import { TestIntlProvider } from "@/test/intl";
import { MESSAGES, type TestLocale } from "./request-intl-fixture";

export { within };

const CORE_MESSAGES = { en: coreEn, pl: corePl };

export async function shownPage(
  page: ReactNode,
  locale: TestLocale,
): Promise<ReturnType<typeof within>> {
  const props: ComponentProps<typeof TestIntlProvider> = {
    locale,
    timeZone: "UTC",
    messages: { ...CORE_MESSAGES[locale], ...MESSAGES[locale] },
    children: page,
  };
  const { prelude } = await prerender(createElement(TestIntlProvider, props));
  const html = await new Response(prelude).text();
  return within(new JSDOM(html).window.document.body as HTMLElement);
}
