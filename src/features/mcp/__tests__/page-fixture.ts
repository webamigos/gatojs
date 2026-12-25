import fs from "node:fs";
import path from "node:path";
import { within } from "@testing-library/dom";
// @ts-expect-error jsdom ships no types and the project does not install them
import { JSDOM } from "jsdom";
import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TestIntlProvider } from "@/test/intl";
import type { Visitor } from "./consent-world-fixture";
import { MESSAGES, type TestLocale } from "./server-intl-fixture";
import { serverRequest } from "./server-request-fixture";

const ERROR_PAGE = path.join(
  process.cwd(),
  "src/app/[locale]/(auth)/oauth/error/page.tsx",
);

const NOBODY = { requestHeaders: async () => new Headers() };

type SearchParams = Record<string, string | string[]>;

type Page = (props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) => Promise<ReactNode>;

export interface OpenedPage {
  html: string;
  text: string;
  buttons: string[];
  usableButtons: string[];
}

const ORIGIN = "http://localhost:3000";

function isUsable(button: HTMLElement): boolean {
  return (
    !button.hasAttribute("disabled") &&
    button.getAttribute("aria-disabled") !== "true"
  );
}

function searchParamsOf(query: string): SearchParams {
  const params = new URLSearchParams(query);
  return Object.fromEntries(
    [...new Set(params.keys())].map((key) => {
      const [first = "", ...rest] = params.getAll(key);
      return [key, rest.length === 0 ? first : [first, ...rest]];
    }),
  );
}

async function open(
  Page: Page,
  visitor: Pick<Visitor, "requestHeaders">,
  query: string,
  locale: TestLocale,
): Promise<OpenedPage> {
  serverRequest.headers = await visitor.requestHeaders();
  serverRequest.locale = locale;
  const page = await Page({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(searchParamsOf(query)),
  });
  const props: ComponentProps<typeof TestIntlProvider> = {
    locale,
    timeZone: "UTC",
    messages: MESSAGES[locale],
    children: page,
  };
  const html = renderToStaticMarkup(createElement(TestIntlProvider, props));
  const { body } = new JSDOM(html).window.document as Document;
  const buttons = within(body).queryAllByRole("button");
  return {
    html,
    text: (body.textContent ?? "").replace(/\s+/g, " "),
    buttons: buttons.map((button) => button.textContent ?? ""),
    usableButtons: buttons
      .filter(isUsable)
      .map((button) => button.textContent ?? ""),
  };
}

export async function openPicker(
  visitor: Visitor,
  query: string,
  locale: TestLocale = "en",
): Promise<OpenedPage> {
  const { default: page } =
    await import("@/app/[locale]/(auth)/oauth/organization/page");
  return open(page, visitor, query, locale);
}

export async function pickerTitle(
  visitor: Visitor,
  query: string,
  locale: TestLocale = "en",
): Promise<unknown> {
  serverRequest.headers = await visitor.requestHeaders();
  serverRequest.locale = locale;
  const { generateMetadata } =
    await import("@/app/[locale]/(auth)/oauth/organization/page");
  const { title } = await generateMetadata({
    params: Promise.resolve({ locale }),
    searchParams: Promise.resolve(searchParamsOf(query)),
  });
  return title;
}

export async function openConsent(
  visitor: Visitor,
  query: string,
  locale: TestLocale = "en",
): Promise<OpenedPage> {
  const { default: page } =
    await import("@/app/[locale]/(auth)/oauth/consent/page");
  return open(page, visitor, query, locale);
}

async function redirectOf(opened: Promise<OpenedPage>): Promise<URL> {
  const outcome: unknown = await opened.catch((error: unknown) => error);
  const digest = String((outcome as { digest?: unknown }).digest ?? "");
  const [kind, , ...rest] = digest.split(";");
  if (kind !== "NEXT_REDIRECT") {
    throw new Error("the page did not redirect", { cause: outcome });
  }
  return new URL(rest.slice(0, -2).join(";"), ORIGIN);
}

export function redirectFromPicker(
  visitor: Visitor,
  query: string,
  locale: TestLocale = "en",
): Promise<URL> {
  return redirectOf(openPicker(visitor, query, locale));
}

export function redirectFromConsent(
  visitor: Visitor,
  query: string,
  locale: TestLocale = "en",
): Promise<URL> {
  return redirectOf(openConsent(visitor, query, locale));
}

export async function openConnectError(
  query: string,
  locale: TestLocale = "en",
): Promise<OpenedPage> {
  if (!fs.existsSync(ERROR_PAGE)) {
    throw new Error("the module has no page /oauth/error");
  }
  const { default: page } = (await import(ERROR_PAGE)) as { default: Page };
  return open(page, NOBODY, query, locale);
}

export async function openConnections(
  visitor: Visitor,
  userId: string,
  locale: TestLocale = "en",
): Promise<OpenedPage> {
  const { moduleSlots } = await import("@/modules.generated");
  const section = moduleSlots.find(
    ({ module, slot }) => module === "mcp" && slot === "account.sections",
  );
  if (section === undefined) {
    throw new Error("the module adds no section to the account page");
  }
  const { default: Section } = await section.component();
  const render = Section as (props: { userId: string }) => Promise<ReactNode>;
  return open(() => render({ userId }), visitor, "", locale);
}
