import { createElement, type ReactNode } from "react";
import { useLocale } from "next-intl";
import type { TestLocale } from "./server-intl-fixture";

// WHY: integration tests load next-intl without a bundler, and its navigation needs one. The test
// locales have Polish as the default, which has no prefix in an address.
const PREFIXES: Record<TestLocale, string> = { en: "/en", pl: "" };

interface LinkProps {
  href: string;
  children?: ReactNode;
}

function Link({ href, children }: LinkProps) {
  const prefix = PREFIXES[useLocale() as TestLocale];
  return createElement("a", { href: `${prefix}${href}` }, children);
}

function redirect({
  href,
  locale,
}: {
  href: string;
  locale: TestLocale;
}): never {
  throw Object.assign(new Error("NEXT_REDIRECT"), {
    digest: `NEXT_REDIRECT;replace;${PREFIXES[locale]}${href};307;`,
  });
}

export const nextRouting = {
  Link,
  redirect,
  useRouter: () => ({
    push: () => undefined,
    replace: () => undefined,
    refresh: () => undefined,
  }),
};
