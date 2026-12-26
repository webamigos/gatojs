import { within } from "@testing-library/dom";
// @ts-expect-error jsdom ships no types and the project does not install them
import { JSDOM } from "jsdom";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { prerender } from "react-dom/static";
import { TestIntlProvider } from "@/test/intl";
import { messages } from "./next-fixture";

export { within };

export type Shown = ReturnType<typeof within>;

export async function shownPage(page: ReactNode): Promise<Shown> {
  const props: ComponentProps<typeof TestIntlProvider> = {
    locale: "en",
    timeZone: "UTC",
    messages,
    children: page,
  };
  const { prelude } = await prerender(createElement(TestIntlProvider, props), {
    onError: () => undefined,
  });
  const html = await new Response(prelude).text();
  const { body } = new JSDOM(html).window.document as Document;
  return within(body);
}
